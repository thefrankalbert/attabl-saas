import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from './errors';
import type { ManagerAct } from '@/lib/admin-roles';

/**
 * Code du responsable et autorisation a usage unique (lot 3 des roles).
 *
 * Tout est juge par la base (migration 20261204190000) : le code est hache
 * (bcrypt) et compare en temps constant, les blocages (5 erreurs par employe,
 * 10 par responsable, 15 minutes) et le journal sont ecrits par elle.
 * L'autorisation dure 2 minutes et ne sert qu'une fois, pour UN acte et UNE
 * commande (ou UN coupon). Ce service ne fait que traduire les reponses.
 */

export interface Approver {
  id: string;
  name: string;
}

export type OverrideRefusal = 'code_faux' | 'employe_bloque' | 'code_bloque' | 'code_absent';

export type OverrideResult =
  { ok: true; overrideId: string } | { ok: false; reason: OverrideRefusal; until?: string };

export interface OverrideRequest {
  act: ManagerAct;
  approverId: string;
  code: string;
  orderId?: string;
  couponId?: string;
  amount?: number;
}

const REFUSALS: readonly OverrideRefusal[] = [
  'code_faux',
  'employe_bloque',
  'code_bloque',
  'code_absent',
];

function mapRpcError(error: { code?: string; hint?: string }, fallback: string): ServiceError {
  if (error.hint === 'code_faible') {
    return new ServiceError(
      'Code trop simple : évitez les suites (123456) et les chiffres répétés.',
      'VALIDATION',
      error,
    );
  }
  if (error.hint === 'code_inutile') {
    return new ServiceError('Vous pouvez faire ce geste sans code.', 'CONFLICT', error);
  }
  if (error.hint === 'responsable_invalide') {
    return new ServiceError('Ce responsable ne peut pas valider ce geste.', 'UNAUTHORIZED', error);
  }
  if (error.code === '42501') {
    return new ServiceError(
      'Vos droits ne permettent pas ce geste, même avec un code.',
      'UNAUTHORIZED',
      error,
    );
  }
  if (error.code === 'P0002') return new ServiceError('Commande introuvable', 'NOT_FOUND', error);
  if (error.code === '22023') return new ServiceError('Donnees invalides', 'VALIDATION', error);
  return new ServiceError(fallback, 'INTERNAL', error);
}

export function createManagerCodeService(supabase: SupabaseClient) {
  return {
    /** L'appelant definit (ou remplace) SON code pour ce restaurant. */
    async defineMyCode(tenantId: string, code: string): Promise<void> {
      const { error } = await supabase.rpc('definir_mon_code', {
        p_tenant: tenantId,
        p_code: code,
      });
      if (error) throw mapRpcError(error, "Le code n'a pas pu être enregistré");
    },

    /** L'appelant a-t-il un code dans ce restaurant ? */
    async hasMyCode(tenantId: string): Promise<boolean> {
      const { data, error } = await supabase.rpc('mon_code_defini', { p_tenant: tenantId });
      if (error) throw mapRpcError(error, 'Lecture du code impossible');
      return data === true;
    },

    /** Le proprietaire efface le code d'un membre. Faux si aucun code. */
    async clearMemberCode(tenantId: string, adminUserId: string): Promise<boolean> {
      const { data, error } = await supabase.rpc('effacer_code_membre', {
        p_tenant: tenantId,
        p_admin_user_id: adminUserId,
      });
      if (error) throw mapRpcError(error, "Le code n'a pas pu être effacé");
      return data === true;
    },

    /** Responsables qui peuvent valider cet acte pour l'appelant. */
    async listApprovers(tenantId: string, act: ManagerAct): Promise<Approver[]> {
      const { data, error } = await supabase.rpc('responsables_pour', {
        p_tenant: tenantId,
        p_acte: act,
      });
      if (error) throw mapRpcError(error, 'Liste des responsables indisponible');
      return ((data ?? []) as { id: string; nom: string | null }[]).map((row) => ({
        id: row.id,
        name: row.nom ?? '',
      }));
    },

    /** Verifie le code et rend une autorisation de 2 minutes, ou la raison du refus. */
    async requestOverride(tenantId: string, input: OverrideRequest): Promise<OverrideResult> {
      const { data, error } = await supabase.rpc('demander_autorisation', {
        p_tenant: tenantId,
        p_acte: input.act,
        p_approbateur: input.approverId,
        p_code: input.code,
        p_order_id: input.orderId ?? null,
        p_coupon_id: input.couponId ?? null,
        p_montant: input.amount ?? null,
      });
      if (error) throw mapRpcError(error, "La validation n'a pas abouti");
      const answer = (data ?? {}) as {
        ok?: boolean;
        autorisation_id?: string;
        raison?: string;
        jusqu?: string;
      };
      if (answer.ok === true && answer.autorisation_id) {
        return { ok: true, overrideId: answer.autorisation_id };
      }
      const reason = REFUSALS.find((r) => r === answer.raison) ?? 'code_faux';
      return { ok: false, reason, until: answer.jusqu };
    },

    /** Consomme une autorisation de coupon (route de caisse, client de l'employe). */
    async consumeCouponOverride(
      tenantId: string,
      overrideId: string,
      couponId: string,
    ): Promise<void> {
      const { error } = await supabase.rpc('utiliser_autorisation', {
        p_autorisation: overrideId,
        p_acte: 'discount',
        p_tenant: tenantId,
        p_order_id: null,
        p_coupon_id: couponId,
        p_montant: null,
      });
      if (error) {
        // 42501 = refus metier de la fonction SQL (autorisation utilisee,
        // expiree, droit retire). Tout le reste est une panne, pas un refus.
        if (error.code === '42501') {
          throw new ServiceError(
            'Validation du responsable expirée ou invalide : redemandez le code.',
            'UNAUTHORIZED',
            error,
          );
        }
        throw new ServiceError('Erreur lors de la validation du responsable', 'INTERNAL', error);
      }
    },
  };
}
