'use server';

import { getAuthenticatedUserForTenant, AuthError, MEMBER_ONLY } from '@/lib/auth/get-session';
import { logger } from '@/lib/logger';
import { ServiceError } from '@/services/errors';
import {
  createManagerCodeService,
  type Approver,
  type OverrideResult,
} from '@/services/manager-code.service';
import {
  clearMemberCodeSchema,
  defineMyCodeSchema,
  listApproversSchema,
  requestOverrideSchema,
} from '@/lib/validations/manager-code.schema';
import { CANCEL_REQ, DISCOUNT_REQ, REFUND_REQ, type ManagerAct } from '@/lib/admin-roles';
import { z } from 'zod';

type Fail = { success: false; error: string };

function failure(err: unknown, context: string): Fail {
  if (err instanceof AuthError || err instanceof ServiceError) {
    return { success: false, error: err.message };
  }
  logger.error(`${context}: unexpected error`, { err });
  return { success: false, error: 'Erreur interne' };
}

const ACT_REQ = { cancel: CANCEL_REQ, discount: DISCOUNT_REQ, refund: REFUND_REQ } as const;

/**
 * Lot 3 : le membre definit SON code de validation (6 chiffres) pour ce
 * restaurant. La base refuse s'il ne detient aucun acte a valider en entier, et
 * refuse les codes trop simples.
 */
export async function actionDefineMyCode(
  tenantId: string,
  code: string,
): Promise<{ success: true } | Fail> {
  const parsed = defineMyCodeSchema.safeParse({ tenantId, code });
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Donnees invalides' };
  }
  try {
    const { supabase } = await getAuthenticatedUserForTenant(parsed.data.tenantId, MEMBER_ONLY);
    await createManagerCodeService(supabase).defineMyCode(parsed.data.tenantId, parsed.data.code);
    return { success: true };
  } catch (err) {
    return failure(err, 'actionDefineMyCode');
  }
}

/** Le membre a-t-il deja un code dans ce restaurant ? */
export async function actionHasMyCode(
  tenantId: string,
): Promise<{ success: true; defined: boolean } | Fail> {
  const parsed = z.string().uuid().safeParse(tenantId);
  if (!parsed.success) return { success: false, error: 'Donnees invalides' };
  try {
    const { supabase } = await getAuthenticatedUserForTenant(parsed.data, MEMBER_ONLY);
    return {
      success: true,
      defined: await createManagerCodeService(supabase).hasMyCode(parsed.data),
    };
  } catch (err) {
    return failure(err, 'actionHasMyCode');
  }
}

/** Le proprietaire efface le code d'un membre (oubli, depart). */
export async function actionClearMemberCode(
  tenantId: string,
  adminUserId: string,
): Promise<{ success: true; cleared: boolean } | Fail> {
  const parsed = clearMemberCodeSchema.safeParse({ tenantId, adminUserId });
  if (!parsed.success) return { success: false, error: 'Donnees invalides' };
  try {
    const { supabase, isOwner } = await getAuthenticatedUserForTenant(
      parsed.data.tenantId,
      MEMBER_ONLY,
    );
    if (!isOwner) {
      return { success: false, error: "Seul le proprietaire efface le code d'un membre." };
    }
    const cleared = await createManagerCodeService(supabase).clearMemberCode(
      parsed.data.tenantId,
      parsed.data.adminUserId,
    );
    return { success: true, cleared };
  } catch (err) {
    return failure(err, 'actionClearMemberCode');
  }
}

/** Responsables qui peuvent valider cet acte pour l'appelant (nom et id). */
export async function actionListApprovers(
  tenantId: string,
  act: ManagerAct,
): Promise<{ success: true; approvers: Approver[] } | Fail> {
  const parsed = listApproversSchema.safeParse({ tenantId, act });
  if (!parsed.success) return { success: false, error: 'Donnees invalides' };
  try {
    const { supabase } = await getAuthenticatedUserForTenant(
      parsed.data.tenantId,
      ACT_REQ[parsed.data.act],
    );
    const approvers = await createManagerCodeService(supabase).listApprovers(
      parsed.data.tenantId,
      parsed.data.act,
    );
    return { success: true, approvers };
  } catch (err) {
    return failure(err, 'actionListApprovers');
  }
}

/**
 * Demande l'autorisation d'UN acte au code d'un responsable. Rend l'identifiant
 * d'autorisation (2 minutes, usage unique) ou la raison du refus (code faux,
 * blocage). Toujours en ligne : la validation ne se fait jamais sur l'appareil.
 */
export async function actionRequestOverride(
  input: unknown,
): Promise<{ success: true; result: OverrideResult } | Fail> {
  const parsed = requestOverrideSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'Donnees invalides' };
  try {
    const { supabase } = await getAuthenticatedUserForTenant(
      parsed.data.tenantId,
      ACT_REQ[parsed.data.act],
    );
    const result = await createManagerCodeService(supabase).requestOverride(parsed.data.tenantId, {
      act: parsed.data.act,
      approverId: parsed.data.approverId,
      code: parsed.data.code,
      orderId: parsed.data.orderId,
      couponId: parsed.data.couponId,
      amount: parsed.data.amount,
    });
    return { success: true, result };
  } catch (err) {
    return failure(err, 'actionRequestOverride');
  }
}
