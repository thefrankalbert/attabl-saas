import { isMfaSatisfied, MFA_REQUIRED_CODE, MFA_REQUIRED_MESSAGE } from '@/lib/auth/mfa-assurance';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { readTenantSlug } from '@/lib/auth/tenant-header';
import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { logger } from '@/lib/logger';
import {
  assignmentLimiter,
  orderSettlementLimiter,
  kitchenItemLimiter,
  getClientIp,
} from '@/lib/rate-limit';
import { verifyOrigin } from '@/lib/csrf';
import {
  TENANT_LOCK_COLUMNS,
  isLockedOnlyByLapsedTrial,
  tenantLockReason,
} from '@/lib/billing/tenant-lock';
import {
  orderMutationSchema,
  type OrderMutationInput,
} from '@/lib/validations/order-mutation.schema';
import {
  actionUpdateOrderStatus,
  actionMarkOrderPaid,
  actionUpdateItemStatus,
  actionSetCourseHeld,
} from '@/app/actions/orders';
import { actionAssignServer, actionReleaseAssignment } from '@/app/actions/assignments';
import { restaurantUnknownResponse } from '@/lib/auth/restaurant-inconnu';
import type { ServiceErrorCode } from '@/services/errors';

// Single idempotent endpoint for offline-replayable order mutations (status
// change, server assignment, release). The durable outbox on a tablet POSTs
// here with a client_request_id; on reconnect it may replay the same request,
// so we dedup on that key (order_mutation_requests) to guarantee the underlying
// action - including a cancel that restocks and releases a coupon - runs exactly
// once. Thin controller: it derives the tenant server-side and delegates to the
// same server actions the online path uses.

/**
 * Age au-dela duquel une reservation d'idempotence non traitee est consideree
 * abandonnee et peut etre reprise.
 *
 * Choisi tres au-dessus de la duree d'une requete normale (une mutation de
 * commande repond en dizaines de millisecondes, et la fonction serveur elle-meme
 * est plafonnee bien en dessous d'une minute). Descendre ce seuil risquerait de
 * relancer une mutation encore en vol; le monter laisserait un encaissement
 * reel bloque plus longtemps en "non synchronise" cote caisse.
 */
const STALE_CLAIM_MS = 60_000;

/**
 * Les gestes de cuisine. A la fin d'un essai sans abonnement (et seulement
 * dans ce cas), ils passent la coupure de cette route: l'action appelee juge
 * ensuite commande par commande (`assertTenantServingForKitchen`, creee avant
 * `trial_ends_at` ?). Decision produit du 2026-11-09. Encaissement et
 * assignations restent refuses.
 */
const KITCHEN_MUTATIONS: ReadonlySet<OrderMutationInput['type']> = new Set([
  'status',
  'item_status',
  'course_held',
]);

/** PostgREST: aucune ligne. Toute autre erreur de lecture est une panne. */
const NO_ROW = 'PGRST116';

/**
 * Lecture en panne: 503, l'entree reste en file. Un 404 y est classe definitif,
 * un encaissement en sortait pour une simple panne passagere.
 */
function unavailable(): NextResponse {
  return NextResponse.json(
    { error: 'Service momentanément indisponible, nouvel essai automatique' },
    { status: 503 },
  );
}

/** Runs the mutation for a given (already tenant-derived) request. */
async function dispatch(
  tenantId: string,
  input: OrderMutationInput,
): Promise<{ success?: boolean; error?: string; paid?: boolean; code?: ServiceErrorCode }> {
  switch (input.type) {
    case 'status':
      return actionUpdateOrderStatus(tenantId, input.orderId, input.status);
    case 'assign':
      return actionAssignServer(tenantId, input.tableId, input.serverId);
    case 'release':
      return actionReleaseAssignment(tenantId, input.assignmentId);
    case 'pay':
      return actionMarkOrderPaid(
        tenantId,
        input.orderId,
        input.method,
        input.tipMinor,
        input.client_request_id,
        input.reference,
        input.cashTenderedMinor,
        input.expectedMinor,
      );
    case 'item_status':
      return actionUpdateItemStatus(tenantId, input.orderId, input.itemIds, input.status);
    case 'course_held':
      return actionSetCourseHeld(tenantId, input.orderId, input.course, input.held);
  }
}

export async function POST(request: Request) {
  try {
    const originErr = verifyOrigin(request);
    if (originErr) return originErr;

    // Le corps est lu AVANT la limitation de debit, contrairement a l'ordre
    // habituel des routes. Raison: le compartiment depend du type de mutation, et
    // un encaissement ne doit pas partager le budget des changements de statut.
    // Le cout est borne (un JSON.parse, taille plafonnee par la plateforme) et
    // verifyOrigin a deja filtre les appels hors domaine juste au-dessus.
    const body = await request.json().catch(() => null);
    const parsed = orderMutationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Donnees invalides' }, { status: 400 });
    }
    const input = parsed.data;

    // Compartiment propre (pas celui de la creation de commande): une rafale de
    // rejeux de statut/assignation a la reconnexion ne doit pas affamer la prise
    // de NOUVELLES commandes derriere l'IP NAT unique du restaurant.
    //
    // Les encaissements ont leur PROPRE compartiment, plus large: partager les
    // 30/min des assignations les faisait tomber en 429 en coup de feu, et comme
    // un 429 est classe transitoire, le paiement partait en file avec le message
    // "en attente de reseau" alors que le reseau allait tres bien.
    // Les gestes article de la cuisine ont eux aussi leur compartiment: le KDS
    // envoie une requete PAR article, donc leur cadence n'a rien de commun avec
    // celle des assignations (OFF-12).
    const limiter =
      input.type === 'pay'
        ? orderSettlementLimiter
        : input.type === 'item_status' || input.type === 'course_held'
          ? kitchenItemLimiter
          : assignmentLimiter;
    const ip = getClientIp(request);
    const { success: allowed } = await limiter.check(ip);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Trop de requêtes' },
        { status: 429, headers: { 'Retry-After': '60' } },
      );
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Non authentifie' }, { status: 401 });

    if (!(await isMfaSatisfied(supabase, user))) {
      return NextResponse.json(
        { error: MFA_REQUIRED_MESSAGE, code: MFA_REQUIRED_CODE },
        { status: 403 },
      );
    }

    // Derive the tenant server-side - never trust a client-supplied tenant id.
    // Primary: the middleware-injected slug (subdomain or /sites path; a replay
    // carries the one of the page where the gesture was made). Fallback for an
    // entry queued before that: the session, when the user is an active member
    // of exactly ONE tenant. Several -> 409 with a code: the outbox keeps the
    // entry until a page of the restaurant sends it. (A 400 here was classified
    // definitive: the payment left the queue.)
    const tenantSlug = readTenantSlug(await headers()).slug;
    let tenantId: string | null = null;
    if (tenantSlug) {
      const { data: tenant, error: tenantError } = await supabase
        .from('tenants')
        .select('id')
        .eq('slug', tenantSlug)
        .is('deleted_at', null)
        .single();
      if (tenantError && tenantError.code !== NO_ROW) return unavailable();
      if (!tenant) return NextResponse.json({ error: 'Tenant non trouvé' }, { status: 404 });
      // Verify the caller belongs to this tenant before touching the idempotency
      // table (RLS also enforces this, but fail fast with a clear 403).
      const { data: adminUser, error: memberError } = await supabase
        .from('admin_users')
        .select('id')
        .eq('user_id', user.id)
        .eq('tenant_id', tenant.id)
        .eq('is_active', true)
        // S11 (audit securite 2026-12-04): un membre retire n'est plus membre.
        .is('deleted_at', null)
        .maybeSingle();
      if (memberError) return unavailable();
      if (!adminUser) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 });
      tenantId = tenant.id;
    } else {
      const { data: memberships, error: membershipsError } = await supabase
        .from('admin_users')
        .select('tenant_id')
        .eq('user_id', user.id)
        .eq('is_active', true)
        .is('deleted_at', null)
        .limit(2);
      if (membershipsError) return unavailable();
      if (memberships && memberships.length > 1) return restaurantUnknownResponse();
      if (memberships?.length === 1) {
        tenantId = memberships[0].tenant_id;
      }
    }
    if (!tenantId) return NextResponse.json({ error: 'Tenant non identifié' }, { status: 400 });

    // COUPURE DU RESTAURANT - avant la reservation d'idempotence.
    //
    // Cette route delegue a `actionMarkOrderPaid`, `actionRefundOrder`,
    // `actionCompOrder`, `actionUpdateOrderStatus`: aucun de ces chemins ne
    // consultait l'etat de l'abonnement. Un restaurant gele encaissait,
    // remboursait et soldait ses tables. Meme cause que sur `/api/orders/pos`:
    // le verrou du middleware ne garde que les PAGES, jamais `/api/*`.
    //
    // Place AVANT la reservation d'idempotence pour deux raisons: une mutation
    // refusee ne doit pas consommer la cle (sinon le rejeu d'apres degel
    // repondrait "deja traite" et la mutation serait perdue), et une file
    // d'attente hors ligne ne doit pas pouvoir encaisser apres le gel.
    //
    // Lecture en service_role: la regle de l'essai expire lit
    // `stripe_subscription_id`, illisible pour `authenticated` (42501, donc
    // 404 pour tout le monde). L'appartenance au restaurant est prouvee
    // juste au-dessus; seule la ligne de `tenantId` est lue.
    const { data: lockRow, error: lockError } = await createAdminClient()
      .from('tenants')
      .select(TENANT_LOCK_COLUMNS)
      .eq('id', tenantId)
      .is('deleted_at', null)
      .single();

    if (lockError && lockError.code !== NO_ROW) return unavailable();
    if (lockError || !lockRow) {
      return NextResponse.json({ error: 'Tenant non trouvé' }, { status: 404 });
    }

    const lockReason = tenantLockReason(lockRow);
    const kitchenFinishing =
      KITCHEN_MUTATIONS.has(input.type) && isLockedOnlyByLapsedTrial(lockRow);
    if (lockReason && !kitchenFinishing) {
      logger.warn('Order mutation refused: tenant access locked', {
        tenantId,
        reason: lockReason,
        type: input.type,
      });
      return NextResponse.json(
        { error: 'Ce restaurant est temporairement indisponible' },
        { status: 403 },
      );
    }

    // Idempotency: claim the key first. A duplicate (replayed) request must not
    // re-run the action - but "duplicate" only dedupes as SUCCESS if the first
    // attempt actually completed (processed_at set). A concurrent in-flight
    // claim (page drain + SW background-sync racing after reconnect) gets 409
    // so the outbox keeps the entry and retries: by then the first attempt has
    // either completed (dedupe success) or failed (key deleted, replay re-runs).
    const { error: claimError } = await supabase
      .from('order_mutation_requests')
      .insert({ client_request_id: input.client_request_id, tenant_id: tenantId });
    if (claimError) {
      if (claimError.code === '23505') {
        const { data: existing } = await supabase
          .from('order_mutation_requests')
          .select('processed_at')
          .eq('client_request_id', input.client_request_id)
          .maybeSingle();
        if (existing?.processed_at) {
          return NextResponse.json({ success: true, deduped: true });
        }
        // Reprise d'une reservation abandonnee. Sans elle, un appelant qui meurt
        // entre l'insertion de la cle et la fin de la mutation (onglet ferme,
        // tablette en veille, timeout de la fonction) laisse une ligne
        // processed_at NULL pour toujours: chaque rejeu recoit 409 jusqu'a
        // epuisement du budget de tentatives, et un encaissement reel est
        // signale a l'operateur comme non synchronise alors qu'il n'a jamais
        // ete applique.
        //
        // La prise est ATOMIQUE: l'UPDATE ne matche que si la ligne est encore
        // non traitee ET encore vieille. Deux repreneurs simultanes ne peuvent
        // pas gagner tous les deux - Postgres reevalue le WHERE apres avoir pris
        // le verrou de ligne, donc le second ne matche plus rien et repart en
        // 409. Le delai depasse largement une requete normale: en dessous, on
        // relancerait une mutation encore en vol.
        const staleCutoff = new Date(Date.now() - STALE_CLAIM_MS).toISOString();
        const { data: takenOver } = await supabase
          .from('order_mutation_requests')
          .update({ created_at: new Date().toISOString() })
          .eq('client_request_id', input.client_request_id)
          .is('processed_at', null)
          .lt('created_at', staleCutoff)
          .select('client_request_id')
          .maybeSingle();

        if (!takenOver) {
          // Reservation encore fraiche: une autre tentative est vraiment en vol.
          // 409 -> l'outbox garde l'entree et reessaie.
          return NextResponse.json({ error: 'Requête en cours' }, { status: 409 });
        }
        logger.warn('Order mutation stale claim taken over', {
          tenantId,
          type: input.type,
        });
        // Reservation reprise: on poursuit et on execute la mutation.
      } else {
        logger.error('Order mutation idempotency claim failed', {
          code: claimError.code,
          tenantId,
        });
        return NextResponse.json({ error: 'Erreur interne' }, { status: 500 });
      }
    }

    // Run the mutation. If it fails, release the key so the outbox can retry
    // (transient) or the operator can re-enter (permanent) without being blocked
    // by a key that never produced an effect.
    let result: { success?: boolean; error?: string; paid?: boolean; code?: ServiceErrorCode };
    try {
      result = await dispatch(tenantId, input);
    } catch (err) {
      await supabase
        .from('order_mutation_requests')
        .delete()
        .eq('client_request_id', input.client_request_id);
      throw err;
    }

    if (result.error) {
      await supabase
        .from('order_mutation_requests')
        .delete()
        .eq('client_request_id', input.client_request_id);
      // The actions signal an UNEXPECTED internal failure with these sentinel
      // messages (orders.ts: 'Erreur interne', assignments.ts: 'Server error'),
      // or with a ServiceError of code INTERNAL (B7: ecriture du registre
      // `payments`, UPDATE de paiement...), whose message is free text. Those
      // are transient -> 500 so the outbox retries; the key was released just
      // above, and the replay re-reads the order server-side (an encaissement
      // already applied answers "deja reglee"). Everything else is a business
      // rejection (validation, permission, conflict) -> 422, permanent,
      // surfaced to the operator.
      const transient =
        result.code === 'INTERNAL' ||
        result.error === 'Erreur interne' ||
        result.error === 'Server error';
      return NextResponse.json({ error: result.error }, { status: transient ? 500 : 422 });
    }

    // Mark the claim as completed so a later replay of the same key dedupes as
    // success instead of answering 409 forever.
    await supabase
      .from('order_mutation_requests')
      .update({ processed_at: new Date().toISOString() })
      .eq('client_request_id', input.client_request_id);

    // `paid: false` remonte le no-op idempotent de markPaid (commande deja
    // reglee): la caisse affiche alors "deja encaissee" au lieu de laisser croire
    // que ce tap a pris un second paiement.
    return NextResponse.json({ success: true, paid: result.paid });
  } catch (err) {
    logger.error('Order mutation route failed', {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: 'Erreur interne' }, { status: 500 });
  }
}
