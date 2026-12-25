import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from '../errors';
import { logger } from '@/lib/logger';
import { toMinorUnits } from '@/lib/utils/money';
import { MAX_TIP_AMOUNT } from '@/lib/validations/order.schema';
import { OTHER_GESTURE_MESSAGE, paymentReferenceServiceError } from '../payment.record-tender';
import { createAssignmentService } from '../assignment.service';

/**
 * Forward-only rank of the kitchen/fulfillment axis of order.status (audit H13).
 * A status may only advance to a higher rank; 'cancelled' is reachable from any
 * non-terminal state. Prevents a stale concurrent write from reverting a 'ready'
 * order back to 'preparing'.
 */
const ORDER_STATUS_RANK: Record<string, number> = {
  pending: 0,
  preparing: 1,
  ready: 2,
  delivered: 3,
};

/**
 * A paid order still not marked served after this delay is treated as served:
 * many floors never tap "servi", and the table must not stay "occupied" for
 * good (owner decision 2026-11-15: follow the market's usage - occupied while
 * the order is in progress, with a manual release and this automatic one).
 */
// Same value hard-coded for non-server callers in close_table_session_if_settled
// (migration 20261115200000): change both together.
export const STALE_PAID_ORDER_MS = 2 * 60 * 60 * 1000;

/**
 * Marqueur (ServiceError.details.reason) d'une annulation refusee parce que de
 * l'argent reste au registre et que la personne n'a pas l'autorité sur l'argent
 * (owner, admin, manager). L'action le traduit au lieu de montrer le texte brut.
 */
export const CANCEL_NEEDS_MONEY_AUTHORITY = 'cancel_needs_money_authority';

/**
 * HINT posed by the database guard `exiger_registre_rembourse_pour_annuler`
 * (migration 20261124210000) when it refuses a cancellation: change both
 * together.
 */
const CANCEL_HINT_NEEDS_REFUND = 'orders_annulation_exige_remboursement';
const CANCEL_HINT_NEEDS_MONEY_AUTHORITY = 'orders_annulation_exige_autorite_argent';
/** HINT of `utiliser_autorisation` (migration 20261204190000): expired or reused. */
const CANCEL_HINT_OVERRIDE_INVALID = 'autorisation_invalide';

/** D5: message of a status change refused on an order still waiting for a waiter. */
export const AWAITING_VALIDATION_MESSAGE =
  "Cette commande attend la validation d'un serveur : validez-la avant de la préparer.";

export function createLifecycleMethods(supabase: SupabaseClient) {
  /**
   * Close a table session once everything on it is settled: paid (a 'partial'
   * bill still owes money) AND served - since #416 a sale paid at the till is
   * still cooking - unless the order is older than STALE_PAID_ORDER_MS (paid
   * but never marked served: owner decision 2026-11-15, market usage).
   *
   * The check and the close run in ONE database function that takes the same
   * table lock as create_order_with_items (migration 20261115200000): before,
   * an order placed between the count and the close landed on a closed
   * session. Tenant-scoped. Best-effort: a failure here must not fail the
   * payment or the kitchen gesture, so it only logs.
   */
  async function closeSessionIfFullySettled(
    sessionId: string,
    tenantId: string,
    tableNumber?: string | null,
  ): Promise<void> {
    const { data: outcome, error } = await supabase.rpc('close_table_session_if_settled', {
      p_session_id: sessionId,
      p_tenant_id: tenantId,
      p_stale_before: new Date(Date.now() - STALE_PAID_ORDER_MS).toISOString(),
    });
    if (error) {
      logger.error('Failed to close table session', { sessionId, tenantId, error });
      return;
    }
    // The visit is over: the server assignment ends with the session, so the
    // next guests do not inherit the previous server (same rule as the manual
    // release). Best-effort, tenant-scoped.
    if (outcome === 'closed' && tableNumber) {
      try {
        await createAssignmentService(supabase).releaseForTableNumber(tenantId, tableNumber);
      } catch (err) {
        logger.error('Failed to end assignment after session close', { sessionId, tenantId, err });
      }
    }
  }

  /**
   * "Liberer la table" (Service screen): closes the table's open session when
   * nothing on it is still owed, served or not - the staff knows the guests
   * left. Refused while money is due: closing would hide an unpaid bill.
   */
  async function releaseTableSession(
    tenantId: string,
    tableNumber: string,
    displayName?: string,
  ): Promise<void> {
    // The floor shows a table occupied when a session matches its number OR its
    // display name (older sessions): look both up, or the button would say
    // "freed" while the table stays occupied.
    const keys = [...new Set([tableNumber, displayName].filter((k): k is string => !!k))];
    const { data: sessions, error } = await supabase
      .from('table_sessions')
      .select('id')
      .eq('tenant_id', tenantId)
      .in('table_number', keys)
      .eq('status', 'open');
    if (error) throw new ServiceError('Erreur de lecture de la table', 'INTERNAL', error);
    const session = (sessions ?? [])[0] as { id: string } | undefined;
    if (!session) throw new ServiceError('Cette table est déjà libre', 'NOT_FOUND');

    // Locked check-and-close in the database: only money due counts here (the
    // staff knows the guests left), and only the service role may ask for that.
    const { data: outcome, error: closeError } = await supabase.rpc(
      'close_table_session_if_settled',
      { p_session_id: session.id, p_tenant_id: tenantId, p_require_served: false },
    );
    if (closeError) {
      throw new ServiceError('Erreur de libération de la table', 'INTERNAL', closeError);
    }
    if (outcome === 'unsettled') {
      throw new ServiceError(
        "Il reste de l'argent du sur cette table: encaissez-la avant de la libérer",
        'CONFLICT',
      );
    }
    if (outcome !== 'closed') {
      throw new ServiceError('Cette table est déjà libre', 'NOT_FOUND');
    }
  }

  /**
   * Automatic release: re-checks every table open for longer than the delay,
   * so a paid table whose order was never marked served frees itself. Run on
   * the screens that show occupancy and before an order is placed. Bounded by
   * the open sessions of ONE tenant.
   */
  async function releaseStaleSessions(tenantId: string, tableNumber?: string): Promise<void> {
    let query = supabase
      .from('table_sessions')
      .select('id, table_number')
      .eq('tenant_id', tenantId)
      .eq('status', 'open');
    // An order only needs ITS table checked, not every table of the restaurant.
    if (tableNumber) query = query.eq('table_number', tableNumber);
    const { data, error } = await query.lt(
      'opened_at',
      new Date(Date.now() - STALE_PAID_ORDER_MS).toISOString(),
    );
    if (error) {
      logger.error('Failed to list stale table sessions', { tenantId, error });
      return;
    }
    for (const row of (data ?? []) as Array<{ id: string; table_number?: string | null }>) {
      await closeSessionIfFullySettled(row.id, tenantId, row.table_number);
    }
  }

  return {
    releaseTableSession,
    releaseStaleSessions,

    /**
     * Public wrapper so other settle paths (comp, kitchen "served") can close a
     * fully-settled table session (audit C1). Tenders close it inside
     * record_tender.
     */
    closeSessionIfFullySettled,

    /**
     * Advance an order's status with a forward-only state machine + optimistic
     * concurrency (audit H13). Rejects backward transitions and races: a stale
     * KDS write can no longer revert a 'ready' order to 'preparing'. Cancellation
     * goes through cancelOrder (this still permits ->cancelled defensively).
     * Always tenant-scoped. markPaid/cancelOrder set their states directly and do
     * not go through here.
     */
    /** Returns false when the order already had this status (no-op), true on a real change. */
    async updateStatus(
      orderId: string,
      tenantId: string,
      status: string,
      // Lot 2 : l'ecran cuisine ecrit par la vue `kitchen_orders`, dont `id` est
      // l'identifiant de cuisine. Memes colonnes ecrites (`status`, `served_at`).
      relation: 'orders' | 'kitchen_orders' = 'orders',
    ): Promise<boolean> {
      // La vue cuisine ne montre jamais une commande a valider (D5) : seule la
      // table porte la colonne.
      const { data: current, error: fetchError } = await supabase
        .from(relation)
        .select(relation === 'orders' ? 'status, awaiting_validation' : 'status')
        .eq('id', orderId)
        .eq('tenant_id', tenantId)
        .maybeSingle();

      if (fetchError) {
        throw new ServiceError('Erreur lors du chargement du statut', 'INTERNAL', fetchError);
      }
      if (!current) {
        throw new ServiceError('Commande introuvable', 'NOT_FOUND');
      }

      const row = current as unknown as { status: string; awaiting_validation?: boolean };
      const from = row.status;
      if (from === status) return false; // idempotent no-op

      // D5 (audit 2026-12-03) : une commande QR a valider ne part pas en
      // cuisine par un changement de statut. Seul "Valider" la libere ; la
      // refuser (annuler) reste possible. La base refuse aussi
      // (trg_statut_commande_a_valider).
      if (row.awaiting_validation && status !== 'cancelled') {
        throw new ServiceError(AWAITING_VALIDATION_MESSAGE, 'CONFLICT');
      }

      if (from === 'delivered' || from === 'cancelled') {
        throw new ServiceError('Cette commande est finalisée', 'CONFLICT');
      }

      const rankFrom = ORDER_STATUS_RANK[from] ?? -1;
      const rankTo = ORDER_STATUS_RANK[status] ?? -1;
      if (status !== 'cancelled' && rankTo <= rankFrom) {
        throw new ServiceError('Transition de statut invalide', 'VALIDATION');
      }

      // C3: stamp served_at when the order reaches the terminal fulfillment state.
      const fulfillmentUpdate: Record<string, unknown> = { status };
      if (status === 'delivered') {
        fulfillmentUpdate.served_at = new Date().toISOString();
      }

      // Optimistic concurrency: only apply if the status is still what we read.
      const { data, error } = await supabase
        .from(relation)
        .update(fulfillmentUpdate)
        .eq('id', orderId)
        .eq('tenant_id', tenantId)
        .eq('status', from)
        .select('id');

      if (error) {
        if ((error as { hint?: string }).hint === 'commande_a_valider') {
          throw new ServiceError(AWAITING_VALIDATION_MESSAGE, 'CONFLICT', error);
        }
        throw new ServiceError('Erreur lors de la mise à jour du statut', 'INTERNAL', error);
      }
      if (!Array.isArray(data) || data.length === 0) {
        // Zero ligne touchee a DEUX causes possibles, et les confondre produit
        // un message faux. Soit un autre poste a fait avancer la commande
        // entre notre lecture et notre ecriture (conflit reel), soit la RLS a
        // masque la ligne parce que l'employe n'a pas le droit d'ecrire - et la
        // RLS ne leve AUCUNE erreur dans ce cas, elle masque. On distingue en
        // relisant: si le statut n'a pas bouge, personne n'a double, c'est un
        // refus. La lecture reste permise a tout membre du restaurant, donc ce
        // diagnostic fonctionne pour celui-la meme qui vient d'etre refuse.
        const { data: apres } = await supabase
          .from(relation)
          .select('status')
          .eq('id', orderId)
          .eq('tenant_id', tenantId)
          .maybeSingle();

        if (apres && (apres.status as string) === from) {
          throw new ServiceError(
            "Vous n'avez pas le droit de modifier cette commande",
            'UNAUTHORIZED',
          );
        }
        throw new ServiceError('La commande a déjà été mise à jour', 'CONFLICT');
      }
      return true;
    },

    /**
     * Hold or fire a whole course of an order (KDS coursing). Held items are not
     * sent to the kitchen; firing sets held=false and stamps fired_at. Tenant-
     * scoped directly via order_items.tenant_id.
     */
    async setCourseHeld(
      orderId: string,
      tenantId: string,
      course: string,
      held: boolean,
      // Lot 2 : par la vue `kitchen_order_items`, `order_id` est l'identifiant de cuisine.
      relation: 'order_items' | 'kitchen_order_items' = 'order_items',
    ): Promise<void> {
      const update: Record<string, unknown> = held
        ? { held: true }
        : { held: false, fired_at: new Date().toISOString() };

      const { error } = await supabase
        .from(relation)
        .update(update)
        .eq('order_id', orderId)
        .eq('tenant_id', tenantId)
        .eq('course', course);

      if (error) {
        throw new ServiceError('Erreur lors du fire/hold du course', 'INTERNAL', error);
      }
    },

    /**
     * Cancel an order AND reverse its side-effects (audit finding C7): restore
     * the ingredients that were destocked and release any single-use coupon it
     * consumed. Before this, cancelling only flipped status='cancelled' and left
     * stock deducted + the coupon burnt.
     *
     * Idempotent: re-cancelling an already-cancelled order is a no-op. A PAID
     * order cannot be plain-cancelled here - that requires a refund (Phase 4) so
     * the financial record is preserved; we throw CONFLICT instead of silently
     * reversing money.
     *
     * Exactly once (audit B67, B68): the cancellation is ONE guarded UPDATE
     * (not paid - a NULL payment status counts as pending -, not already
     * cancelled). Postgres re-checks those filters on the locked row, so of two
     * concurrent cancellations, or a cancellation racing an encashment, only
     * one write lands, and an order cannot end up paid AND cancelled (the
     * database refuses it too, migration 20261124150000).
     *
     * Returns true only to the call whose UPDATE touched the row: the caller
     * restocks only then (audit B123). The coupon is NOT released here: the
     * caller asks the database to release it from the ORDER
     * (`rendre_coupon_commande`, service role, migration 20261124151500), which
     * checks the order is cancelled, the coupon belongs to the same restaurant
     * and was not given back yet.
     *
     * Money still in the ledger (migration 20261124210000): the database, not
     * this service, judges an order whose ledger `payments` holds money (net of
     * refunds). Net covering the amount due: refund first, for every role. Net
     * positive below the due (a deposit): only the money authority (owner,
     * admin, manager) may cancel. The refusal carries a HINT that is mapped
     * below to a clear message; no second computation of the ledger here.
     */
    async cancelOrder(orderId: string, tenantId: string, overrideId?: string): Promise<boolean> {
      // Lot 3 : une seule fonction en base (`annuler_commande`, SECURITY
      // INVOKER : tous les declencheurs de `orders` s'appliquent). Avec une
      // autorisation de responsable, elle la consomme DANS la transaction de
      // l'annulation. Memes filtres qu'avant : pas deja annulee, pas payee.
      const { data: cancelledNow, error: updateError } = await supabase.rpc('annuler_commande', {
        p_order_id: orderId,
        p_tenant_id: tenantId,
        p_autorisation: overrideId ?? null,
      });
      if (updateError) {
        // 42501: a guard trigger refused (no orders.pay, or an offered /
        // refunded order without the money authority).
        const { code, hint } = updateError as { code?: string; hint?: string };
        if (code === '42501' && hint === CANCEL_HINT_OVERRIDE_INVALID) {
          throw new ServiceError(
            'Validation du responsable expirée ou invalide : redemandez le code.',
            'UNAUTHORIZED',
            updateError,
          );
        }
        if (code === '42501' && hint === CANCEL_HINT_NEEDS_REFUND) {
          throw new ServiceError(
            'Une commande payée ne peut pas être annulée - utiliser un remboursement',
            'CONFLICT',
            updateError,
          );
        }
        if (code === '42501' && hint === CANCEL_HINT_NEEDS_MONEY_AUTHORITY) {
          throw new ServiceError(
            "Cette commande a un acompte au registre : l'annuler revient au propriétaire ou à un gérant",
            'CONFLICT',
            { reason: CANCEL_NEEDS_MONEY_AUTHORITY },
          );
        }
        if (code === '42501') {
          throw new ServiceError(
            "Vous n'avez pas le droit d'annuler cette commande",
            'UNAUTHORIZED',
            updateError,
          );
        }
        throw new ServiceError("Erreur lors de l'annulation", 'INTERNAL', updateError);
      }

      if (cancelledNow !== true) {
        // Nothing touched: say why. Already cancelled is the idempotent no-op,
        // paid needs a refund, and a row the policy hides (no orders.take nor kitchen.track)
        // is a refusal - RLS raises no error, it only hides.
        const { data: order, error: fetchError } = await supabase
          .from('orders')
          .select('status, payment_status')
          .eq('id', orderId)
          .eq('tenant_id', tenantId)
          .maybeSingle();
        if (fetchError) {
          throw new ServiceError(
            'Erreur lors du chargement de la commande',
            'INTERNAL',
            fetchError,
          );
        }
        if (!order) {
          throw new ServiceError('Commande introuvable', 'NOT_FOUND');
        }
        if (order.status === 'cancelled') {
          return false; // already cancelled - no-op
        }
        if (order.payment_status === 'paid') {
          throw new ServiceError(
            'Une commande payée ne peut pas être annulée - utiliser un remboursement',
            'CONFLICT',
          );
        }
        throw new ServiceError(
          "Vous n'avez pas le droit de modifier cette commande",
          'UNAUTHORIZED',
        );
      }

      return true;
    },

    /**
     * Mark an order as paid - payment_method, payment_status, paid_at, the till
     * tip, and the ledger row, in one database transaction. Always scoped to
     * tenant_id for isolation.
     *
     * C3 (Phase 3): payment is DECOUPLED from fulfillment. markPaid no longer
     * touches orders.status - the fulfillment axis is driven solely by the KDS/POS
     * fulfillment action (updateStatus). This makes "paid but
     * not yet served" and "served but unpaid" representable, and keeps a paid-but-
     * unprepared order on the KDS active board (which filters on status, not
     * payment) instead of wrongly dropping it.
     *
     * Idempotent: the database call is scoped to payment_status='pending' (same
     * guard as the POS route applyPosPayment). A double-tap / network retry on
     * an already-paid order matches nothing and is a no-op - it never re-stamps
     * paid_at nor adds the till tip twice. Returns whether the order was
     * actually flipped from pending to paid by this call.
     */
    async markPaid(
      orderId: string,
      tenantId: string,
      payload: {
        method: string;
        /**
         * Transaction reference from the phone, required by the database for
         * mobile money only, ignored for cash and card (migration 20261212120000).
         */
        reference?: string | null;
        /**
         * Cash handed over by the customer, integer minor units (cash only,
         * receipt information; the database ignores an inconsistent value).
         */
        cashTendered?: number | null;
        tipAmount?: number;
        /** Idempotency key of the gesture: a replay finds the original tender. */
        clientRequestId?: string;
        /** admin_users.id of the cashier (traced on the ledger row). */
        createdBy?: string;
      },
    ): Promise<{ paid: boolean }> {
      // payload.tipAmount is in integer MINOR units (orders.tip_amount is BIGINT
      // minor). The caller (PaymentModal -> actionMarkOrderPaid) converts the
      // major keypad amount with the order currency before sending. It is the
      // tip ADDED at the till: the database adds it to the one the customer
      // left (audit pourboires 2026-11-20, constat B).
      const tipAdded = payload.tipAmount && payload.tipAmount > 0 ? payload.tipAmount : 0;
      if (tipAdded > 0) {
        const { data: before, error: beforeError } = await supabase
          .from('orders')
          .select('tip_amount, display_currency, payment_status')
          .eq('id', orderId)
          .eq('tenant_id', tenantId)
          .maybeSingle();
        if (beforeError) {
          // 'Erreur interne' is the sentinel /api/orders/mutations maps to 500:
          // a transient read failure must stay retryable in the offline outbox.
          throw new ServiceError('Erreur interne', 'INTERNAL', beforeError);
        }
        // Only a still-pending order gets a tip. An already-settled one (replay
        // of a payment that went through) skips the ceiling: the database call
        // below matches nothing and answers paid:false, instead of refusing a
        // replay whose first attempt already added the tip.
        if (before && before.payment_status === 'pending') {
          // Same ceiling as the order route (MAX_TIP_AMOUNT in MAJOR units of
          // the order currency), on the resulting tip (constat F). Checked here
          // for a clear message; the database enforces it again on the real
          // sum, with the same ceiling (migration 20261120220000).
          const ceiling = toMinorUnits(MAX_TIP_AMOUNT, before.display_currency as string | null);
          if (Number(before.tip_amount || 0) + tipAdded > ceiling) {
            throw new ServiceError('Pourboire trop élevé', 'VALIDATION');
          }
        }
      }

      // Tip, ledger row, status, paid_at and table release in ONE transaction:
      // encaisser_commande delegates to record_tender (migration
      // 20261204130100). It reads the order state as the caller (RLS) and only
      // settles a still-'pending', not cancelled order; the gesture key makes a
      // replay a no-op.
      const { data, error } = await supabase.rpc('encaisser_commande', {
        p_order_id: orderId,
        p_tenant_id: tenantId,
        p_method: payload.method,
        p_tip_ajout: tipAdded,
        p_client_request_id: payload.clientRequestId ?? null,
        p_created_by: payload.createdBy ?? null,
        p_reference: payload.reference ?? null,
        // Envoyee seulement si saisie (sinon la fonction SQL prend NULL). Le code lit
        // aussi cash_tendered : la migration 20261213140000 passe AVANT le code.
        ...(payload.cashTendered != null ? { p_cash_tendered: payload.cashTendered } : {}),
      });

      if (error) {
        logger.error('Payment not recorded (flip and ledger rolled back together)', {
          orderId,
          tenantId,
          error,
        });
        // The database REFUSED: a definitive answer, never retried by the
        // offline outbox. 23514 is a check violation, raised by more than one
        // rule: the plan lock on the tip (PR #444, enforce_order_plan_features)
        // and the list of payment methods (orders_payment_method_check) - the
        // message tells them apart. 22023 / 42501 = guard, ceiling, rights.
        // Anything else is transient: 'Erreur interne' keeps it retryable, and
        // nothing was booked, so a retry cannot collect twice.
        const {
          code,
          message = '',
          hint,
        } = error as { code?: string; message?: string; hint?: string };
        // Reference de la transaction refusee (manquante, invalide, deja
        // servie) : reponse definitive, jamais rejouee par la file hors ligne.
        const referenceError = paymentReferenceServiceError(hint, error);
        if (referenceError) throw referenceError;
        if (hint === 'cle_autre_geste') {
          throw new ServiceError(OTHER_GESTURE_MESSAGE, 'VALIDATION', error);
        }
        if (code === '23514' && message.includes('Tips require')) {
          throw new ServiceError('Pourboire non inclus dans votre offre', 'VALIDATION', error);
        }
        if (code === '23514' && message.includes('orders_payment_method_check')) {
          throw new ServiceError('Moyen de paiement non accepte', 'VALIDATION', error);
        }
        if (code === '42501' && message.includes('commande a 0')) {
          throw new ServiceError(
            'Cette note est à 0. Demandez au gérant de la solder.',
            'VALIDATION',
            error,
          );
        }
        if (code === '23514' || code === '22023' || code === '42501') {
          throw new ServiceError("Le paiement n'a pas pu être enregistré", 'VALIDATION', error);
        }
        throw new ServiceError('Erreur interne', 'INTERNAL', error);
      }

      const result = (data ?? {}) as {
        paid?: boolean;
        session_id?: string | null;
        payment_status?: string | null;
        status?: string | null;
      };

      // Nothing flipped: say why instead of "already settled" for everything.
      // A cancelled order keeps payment_status 'pending', and an order out of
      // reach (another restaurant, deleted) comes back without any state.
      if (!result.paid && result.status === 'cancelled') {
        throw new ServiceError(
          'Cette commande est annulée : elle ne peut pas être encaissée.',
          'VALIDATION',
        );
      }
      if (!result.paid && !result.payment_status) {
        throw new ServiceError('Commande introuvable', 'NOT_FOUND');
      }

      // A partly paid order is settled tender by tender from its details
      // (OrderPaymentPanel): this screen would ask for the full amount. It used
      // to answer "success, already settled" - the cashier believed the money
      // was in.
      if (!result.paid && result.payment_status === 'partial') {
        throw new ServiceError(
          'Cette commande a déjà reçu un paiement partiel. Encaissez le reste depuis le detail de la commande.',
          'VALIDATION',
        );
      }

      // The table session is closed by the database in the same transaction
      // (record_tender, lot commandes 3.2): nothing left to do here.
      return { paid: result.paid === true };
    },
  };
}
