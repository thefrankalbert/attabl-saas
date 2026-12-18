import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from '@/services/errors';
import { logger } from '@/lib/logger';
import { PLAN_TOTALS } from '@/lib/billing/pricing';
import {
  normalizeTransactionRef,
  parseOrangeMoneyReceipt,
} from '@/lib/billing/orange-money/parse-sms';
import {
  decryptBalance,
  encryptBalance,
  balanceFingerprint,
} from '@/lib/billing/orange-money/balance-cipher';

/**
 * Abonnement par Orange Money verifie par SMS (decision du proprietaire du
 * 2026-12-12). Le client passe ici est TOUJOURS le client service_role : les
 * tables ne sont ecrites que par lui. L'appelant a deja verifie qui agit
 * (signature du telephone, droit billing.manage, ou super administrateur aal2).
 * Toute la decision (montant, solde, payeur, gel, periode) vit dans les
 * fonctions SQL `mm_declare` / `mm_try_match` / `mm_admin_decide`, atomiques.
 */

export const MM_OPERATOR = 'orange_money';

export type MatchOutcome =
  | 'applied'
  | 'needs_review'
  | 'no_sms'
  | 'no_declaration'
  | 'late_sms'
  | 'already_settled'
  | 'tenant_not_found'
  | 'unknown_payment';

export interface RecordSmsResult {
  outcome: 'ignored' | 'duplicate' | MatchOutcome;
  transactionRef?: string;
  /** Restaurant prolonge (cache a vider, sessions carte a fermer). */
  tenantId?: string;
  tenantSlug?: string;
}

export interface DeclareInput {
  plan: 'starter' | 'pro' | 'business';
  billingInterval: 'monthly' | 'yearly';
  transactionRef: string;
  payerPhone: string;
}

export interface DeclareResult {
  paymentId: string;
  status: 'pending' | 'applied' | 'needs_review';
  periodEnd: string | null;
}

export type DecisionInput =
  | {
      paymentId: string;
      decision: 'confirm';
      receivedAmount: number;
      reason?: string;
      extraTransactionRefs?: string[];
    }
  | { paymentId: string; decision: 'refuse'; reason: string };

type BalanceCheck = 'ok' | 'mismatch' | 'unknown';

const UNIQUE_VIOLATION = '23505';

function outcomeOf(data: unknown): Record<string, unknown> {
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
}

/** Chiffres seuls ; un numero trop court ou trop long est refuse. */
export function normalizePayerPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  return /^[0-9]{8,15}$/.test(digits) ? digits : null;
}

export function createMobileMoneySubscriptionService(admin: SupabaseClient) {
  /**
   * Continuite du solde : "solde de reference + montant = solde annonce".
   * Lecture seule : la reference n'avance qu'APRES l'insertion du SMS (une
   * insertion ratee ne la deplace pas, contre-audit N12).
   */
  async function balanceVerdict(
    deviceId: string,
    amount: number,
    balanceCents: number | null,
  ): Promise<{ verdict: BalanceCheck; previousEnc: string | null }> {
    if (balanceCents === null) return { verdict: 'unknown', previousEnc: null };
    const { data, error } = await admin
      .from('subscription_mm_devices')
      .select('balance_enc')
      .eq('device_id', deviceId)
      .maybeSingle();
    if (error) throw new ServiceError('Solde de reference illisible', 'INTERNAL');
    const previousEnc = (data?.balance_enc as string | null | undefined) ?? null;
    const previous = decryptBalance(previousEnc);
    if (previous === null) return { verdict: 'unknown', previousEnc };
    return {
      verdict: previous + amount * 100 === balanceCents ? 'ok' : 'mismatch',
      previousEnc,
    };
  }

  /**
   * Avance la reference en comparer-et-echanger sur la valeur chiffree : deux
   * SMS simultanes ne s'ecrasent pas. Rend faux si un autre SMS est passe avant.
   * La reference n'avance QUE sur un SMS verifie : jamais depuis le solde
   * annonce par un SMS non verifie, meme confirme (contre-audit N1).
   */
  async function advanceAnchor(
    deviceId: string,
    previousEnc: string,
    balanceCents: number,
  ): Promise<boolean> {
    const { data, error } = await admin
      .from('subscription_mm_devices')
      .update({ balance_enc: encryptBalance(balanceCents) })
      .eq('device_id', deviceId)
      .eq('balance_enc', previousEnc)
      .select('device_id');
    if (error) throw new ServiceError('Solde de reference non enregistre', 'INTERNAL');
    return (data ?? []).length === 1;
  }

  return {
    /** Signal de vie du telephone (evenement system:ping). */
    async recordPing(deviceId: string, now: Date): Promise<void> {
      const { error } = await admin
        .from('subscription_mm_devices')
        .upsert(
          { device_id: deviceId, last_ping_at: now.toISOString(), silent_alerted_at: null },
          { onConflict: 'device_id' },
        );
      if (error) throw new ServiceError('Signal du telephone non enregistre', 'INTERNAL');
    },

    /**
     * Un SMS recu par le telephone. Les SMS qui ne sont pas une reception Orange
     * Money reconnue sont ignores (rien n'est stocke). Rejouer le meme SMS est
     * sans effet : le numero de transaction est unique.
     */
    async recordSms(
      input: { deviceId: string; sender: string; text: string; receivedAt: Date },
      now: Date,
    ): Promise<RecordSmsResult> {
      const { error: signalError } = await admin
        .from('subscription_mm_devices')
        .upsert(
          { device_id: input.deviceId, last_sms_at: now.toISOString(), silent_alerted_at: null },
          { onConflict: 'device_id' },
        );
      if (signalError) {
        logger.warn('Orange Money: dernier signal du telephone non enregistre', {
          deviceId: input.deviceId,
        });
      }

      const receipt = parseOrangeMoneyReceipt(input.text);
      if (!receipt) return { outcome: 'ignored' };

      const balanceFp = balanceFingerprint(receipt.balanceCents);
      type PriorSms = {
        id: string;
        amount: number;
        payer_msisdn: string | null;
        body_redacted: string;
        balance_fp: string | null;
      };
      const readExisting = async (): Promise<PriorSms | null> => {
        const { data, error } = await admin
          .from('subscription_mm_sms')
          .select('id, amount, payer_msisdn, body_redacted, balance_fp')
          .eq('operator', MM_OPERATOR)
          .eq('transaction_ref', receipt.transactionRef)
          .maybeSingle();
        if (error) throw new ServiceError('SMS illisible', 'INTERNAL');
        return data as PriorSms | null;
      };
      // Meme numero, texte different (montant, payeur ou reste du message) : un
      // des deux SMS est faux. Jamais en silence : alerte, et la ligne deja la
      // est marquee en conflit. Son solde n'est PAS declasse (elle peut etre la
      // vraie) ; elle ne paie simplement plus rien sans une personne.
      // Faux positif connu : apres un changement de MOBILE_MONEY_BALANCE_KEY,
      // l'empreinte du solde change ; un vrai SMS renvoye par le telephone est
      // alors marque en conflit. A trancher en console.
      const flagConflict = async (prior: PriorSms) => {
        if (
          Number(prior.amount) === receipt.amount &&
          prior.payer_msisdn === receipt.payerMsisdn &&
          prior.body_redacted === receipt.bodyRedacted &&
          prior.balance_fp === balanceFp
        ) {
          return;
        }
        logger.error('Orange Money: deux SMS differents pour le meme numero de transaction', {
          transactionRef: receipt.transactionRef,
        });
        const { error } = await admin
          .from('subscription_mm_sms')
          .update({ conflict_at: now.toISOString() })
          .eq('id', prior.id)
          .is('conflict_at', null);
        if (error) throw new ServiceError('SMS non enregistre', 'INTERNAL');
      };

      const existing = await readExisting();
      if (existing) await flagConflict(existing);
      let duplicate = existing !== null;
      if (!duplicate) {
        const { verdict, previousEnc } = await balanceVerdict(
          input.deviceId,
          receipt.amount,
          receipt.balanceCents,
        );
        const { error } = await admin.from('subscription_mm_sms').insert({
          device_id: input.deviceId,
          operator: MM_OPERATOR,
          sender: input.sender.slice(0, 100),
          transaction_ref: receipt.transactionRef,
          amount: receipt.amount,
          payer_msisdn: receipt.payerMsisdn,
          received_at: input.receivedAt.toISOString(),
          body_redacted: receipt.bodyRedacted,
          balance_fp: balanceFp,
          balance_check: verdict,
        });
        if (error && error.code !== UNIQUE_VIOLATION) {
          throw new ServiceError('SMS non enregistre', 'INTERNAL');
        }
        duplicate = error !== null;
        if (duplicate) {
          const prior = await readExisting();
          if (prior) await flagConflict(prior);
        }
        if (!duplicate && verdict === 'ok' && previousEnc && receipt.balanceCents !== null) {
          const advanced = await advanceAnchor(
            input.deviceId,
            previousEnc,
            receipt.balanceCents,
          ).catch(() => false);
          if (!advanced) {
            // Un autre SMS a avance la reference entre-temps, ou l'ecriture a
            // echoue : rien n'est certain, une personne regarde.
            const { error: downgradeError } = await admin
              .from('subscription_mm_sms')
              .update({ balance_check: 'unknown' })
              .eq('operator', MM_OPERATOR)
              .eq('transaction_ref', receipt.transactionRef);
            if (downgradeError) throw new ServiceError('SMS non enregistre', 'INTERNAL');
          }
        }
      }

      const { data, error } = await admin.rpc('mm_try_match', {
        p_operator: MM_OPERATOR,
        p_ref: receipt.transactionRef,
        p_now: now.toISOString(),
      });
      if (error) throw new ServiceError('Rapprochement impossible', 'INTERNAL');
      const match = outcomeOf(data);
      if (match.outcome === 'late_sms' && match.amount_differs === true) {
        logger.error('Orange Money: SMS tardif, montant different de la confirmation manuelle', {
          paymentId: match.payment_id,
        });
      }
      let tenantSlug: string | undefined;
      if (match.outcome === 'applied' && typeof match.tenant_id === 'string') {
        const { data: t } = await admin
          .from('tenants')
          .select('slug')
          .eq('id', match.tenant_id)
          .maybeSingle();
        tenantSlug = (t?.slug as string | undefined) ?? undefined;
      }
      return {
        outcome: duplicate ? 'duplicate' : ((match.outcome as MatchOutcome) ?? 'no_declaration'),
        transactionRef: receipt.transactionRef,
        tenantId: tenantSlug ? (match.tenant_id as string) : undefined,
        tenantSlug,
      };
    },

    /**
     * Declaration du restaurant. Le montant attendu est fixe ICI, cote serveur,
     * depuis la grille de prix : jamais depuis le client. Insertion et
     * rapprochement sont atomiques (`mm_declare`).
     */
    async declare(
      tenantId: string,
      userId: string,
      input: DeclareInput,
      now: Date,
    ): Promise<DeclareResult> {
      const ref = normalizeTransactionRef(input.transactionRef);
      if (!ref) {
        throw new ServiceError(
          'Ce numéro de transaction ne ressemble pas à celui du SMS Orange Money.',
          'VALIDATION',
        );
      }
      const payer = normalizePayerPhone(input.payerPhone);
      if (!payer) {
        throw new ServiceError('Indiquez le numéro Orange Money qui a payé.', 'VALIDATION');
      }

      const { data: tenant, error: tenantError } = await admin
        .from('tenants')
        .select('id, currency, deleted_at, suspended_at')
        .eq('id', tenantId)
        .maybeSingle();
      if (tenantError) throw new ServiceError('Restaurant illisible.', 'INTERNAL');
      if (!tenant || tenant.deleted_at)
        throw new ServiceError('Restaurant introuvable.', 'NOT_FOUND');
      if (tenant.suspended_at) {
        throw new ServiceError(
          'Ce restaurant est suspendu. Contactez le support ATTABL.',
          'CONFLICT',
        );
      }
      if (tenant.currency !== 'XOF') {
        throw new ServiceError('Paiement Orange Money indisponible pour cette devise.', 'CONFLICT');
      }

      const { data, error } = await admin.rpc('mm_declare', {
        p_tenant_id: tenantId,
        p_user_id: userId,
        p_ref: ref,
        p_plan: input.plan,
        p_interval: input.billingInterval,
        p_amount: PLAN_TOTALS[input.plan][input.billingInterval],
        p_currency: tenant.currency,
        p_payer: payer,
        p_now: now.toISOString(),
      });
      if (error) throw new ServiceError('Déclaration non enregistrée.', 'INTERNAL');
      const match = outcomeOf(data);
      if (match.outcome === 'ref_used' || match.outcome === 'already_open') {
        throw new ServiceError(
          match.outcome === 'ref_used'
            ? 'Ce numéro de transaction est déjà utilisé.'
            : 'Un paiement est déjà en vérification pour ce restaurant.',
          'CONFLICT',
        );
      }
      const status =
        match.outcome === 'applied'
          ? 'applied'
          : match.outcome === 'needs_review'
            ? 'needs_review'
            : 'pending';
      return {
        paymentId: String(match.payment_id),
        status,
        periodEnd: typeof match.period_end === 'string' ? match.period_end : null,
      };
    },

    /**
     * Decision du super administrateur sur une exception. La decision et son
     * journal sont ecrits dans la meme transaction SQL (`mm_admin_decide`).
     */
    async decide(
      input: DecisionInput,
      actor: { userId: string; email?: string },
      now: Date,
    ): Promise<Record<string, unknown>> {
      const extra =
        input.decision === 'confirm'
          ? (input.extraTransactionRefs ?? []).map(normalizeTransactionRef)
          : [];
      if (extra.some((r) => r === null)) {
        return { outcome: 'extra_sms_unavailable' };
      }
      const { data, error } = await admin.rpc('mm_admin_decide', {
        p_payment_id: input.paymentId,
        p_decision: input.decision,
        p_received: input.decision === 'confirm' ? input.receivedAmount : null,
        p_reason: input.reason ?? null,
        p_actor: actor.userId,
        p_actor_email: actor.email ?? null,
        p_extra_refs: extra,
        p_now: now.toISOString(),
      });
      if (error) throw new ServiceError('Décision non enregistrée.', 'INTERNAL');
      return outcomeOf(data);
    },

    /** Restaurant d'une declaration (pour les controles faits hors base, ex. Stripe). */
    async tenantOfPayment(paymentId: string): Promise<string | null> {
      const { data, error } = await admin
        .from('subscription_mm_payments')
        .select('tenant_id')
        .eq('id', paymentId)
        .maybeSingle();
      if (error) throw new ServiceError('Déclaration illisible.', 'INTERNAL');
      return (data?.tenant_id as string | undefined) ?? null;
    },

    /**
     * Le super administrateur saisit le solde REEL lu dans l'application Orange
     * Money : seule source sure de la reference (mise en service, apres un
     * retrait, apres un faux SMS). Journalise ; le solde n'apparait jamais en
     * clair dans le journal.
     */
    async setBalanceAnchor(
      deviceId: string,
      balanceCents: number,
      actor: { userId: string; email?: string },
    ): Promise<void> {
      const encrypted = encryptBalance(balanceCents);
      if (!encrypted) {
        throw new ServiceError(
          'Cle de chiffrement du solde absente (MOBILE_MONEY_BALANCE_KEY).',
          'INTERNAL',
        );
      }
      // Reference et journal dans la meme transaction (fonction SQL).
      const { data, error } = await admin.rpc('mm_set_balance', {
        p_device_id: deviceId,
        p_balance_enc: encrypted,
        p_actor: actor.userId,
        p_actor_email: actor.email ?? null,
      });
      if (error) throw new ServiceError('Solde non enregistré.', 'INTERNAL');
      if (data !== true) throw new ServiceError('Téléphone inconnu.', 'NOT_FOUND');
    },
  };
}
