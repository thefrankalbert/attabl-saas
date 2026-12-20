'use server';

import { getAuthenticatedUserForTenant, AuthError } from '@/lib/auth/get-session';
import { logger } from '@/lib/logger';
import { ServiceError } from '@/services/errors';
import { assertTenantServing, TenantLockedError } from '@/lib/billing/assert-tenant-serving';
import {
  createCashSessionService,
  type CashierView,
  type CashPreview,
  type CashSessionRow,
} from '@/services/cash-session.service';
import {
  closeCashSchema,
  declareCountSchema,
  defaultFloatSchema,
  openCashSchema,
  recountSchema,
  sessionRefSchema,
} from '@/lib/validations/cash-session.schema';
import type { PermissionRequirement } from '@/lib/permissions';
import { z } from 'zod';

type Fail = { success: false; error: string };

/** Ecran de caisse : compter (caissier) ou cloturer (gerant). */
const CASH_ACCESS: PermissionRequirement = { anyOf: ['cash.count', 'cash.close'] };
const CASH_CLOSE: PermissionRequirement = 'cash.close';

function failure(err: unknown, context: string): Fail {
  if (err instanceof AuthError || err instanceof ServiceError || err instanceof TenantLockedError) {
    return { success: false, error: err.message };
  }
  logger.error(`${context}: unexpected error`, { err });
  return { success: false, error: 'Erreur interne' };
}

/** Etat de la caisse pour le caissier. Jamais l'attendu (F.8). */
export async function actionGetMyCash(
  tenantId: string,
): Promise<{ success: true; view: CashierView } | Fail> {
  const parsed = z.string().uuid().safeParse(tenantId);
  if (!parsed.success) return { success: false, error: 'Donnees invalides' };
  try {
    const { supabase } = await getAuthenticatedUserForTenant(parsed.data, CASH_ACCESS);
    return { success: true, view: await createCashSessionService(supabase).myCash(parsed.data) };
  } catch (err) {
    return failure(err, 'actionGetMyCash');
  }
}

/** Ouvrir la caisse. Un fond autre que le fond par defaut : gerant seulement. */
export async function actionOpenCash(
  tenantId: string,
  openingFloat?: number,
): Promise<{ success: true; sessionId: string } | Fail> {
  const parsed = openCashSchema.safeParse({ tenantId, openingFloat });
  if (!parsed.success) return { success: false, error: 'Donnees invalides' };
  try {
    const { supabase } = await getAuthenticatedUserForTenant(parsed.data.tenantId, CASH_ACCESS);
    await assertTenantServing(parsed.data.tenantId);
    const sessionId = await createCashSessionService(supabase).open(
      parsed.data.tenantId,
      parsed.data.openingFloat,
    );
    return { success: true, sessionId };
  } catch (err) {
    return failure(err, 'actionOpenCash');
  }
}

/** Declaration unique du caissier (F.9). */
export async function actionDeclareCount(
  tenantId: string,
  sessionId: string,
  amount: number,
): Promise<{ success: true } | Fail> {
  const parsed = declareCountSchema.safeParse({ tenantId, sessionId, amount });
  if (!parsed.success) return { success: false, error: 'Donnees invalides' };
  try {
    const { supabase } = await getAuthenticatedUserForTenant(parsed.data.tenantId, CASH_ACCESS);
    await createCashSessionService(supabase).declareCount(
      parsed.data.tenantId,
      parsed.data.sessionId,
      parsed.data.amount,
    );
    return { success: true };
  } catch (err) {
    return failure(err, 'actionDeclareCount');
  }
}

/** Le gerant demande un nouveau comptage (journalise). */
export async function actionRequestRecount(
  tenantId: string,
  sessionId: string,
  reason: string,
): Promise<{ success: true } | Fail> {
  const parsed = recountSchema.safeParse({ tenantId, sessionId, reason });
  if (!parsed.success) return { success: false, error: 'Motif requis (3 caractères au moins)' };
  try {
    const { supabase } = await getAuthenticatedUserForTenant(parsed.data.tenantId, CASH_CLOSE);
    await createCashSessionService(supabase).requestRecount(
      parsed.data.tenantId,
      parsed.data.sessionId,
      parsed.data.reason,
    );
    return { success: true };
  } catch (err) {
    return failure(err, 'actionRequestRecount');
  }
}

/** Apercu du gerant : attendu, compte, ecart, especes arrivees apres le comptage. */
export async function actionPreviewCash(
  tenantId: string,
  sessionId: string,
): Promise<{ success: true; preview: CashPreview } | Fail> {
  const parsed = sessionRefSchema.safeParse({ tenantId, sessionId });
  if (!parsed.success) return { success: false, error: 'Donnees invalides' };
  try {
    const { supabase } = await getAuthenticatedUserForTenant(parsed.data.tenantId, CASH_CLOSE);
    return {
      success: true,
      preview: await createCashSessionService(supabase).preview(
        parsed.data.tenantId,
        parsed.data.sessionId,
      ),
    };
  } catch (err) {
    return failure(err, 'actionPreviewCash');
  }
}

/** Cloture par le gerant. */
export async function actionCloseCash(input: {
  tenantId: string;
  sessionId: string;
  countedAmount?: number;
  note?: string;
}): Promise<
  { success: true; result: { expected: number; counted: number; variance: number } } | Fail
> {
  const parsed = closeCashSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'Donnees invalides' };
  try {
    const { supabase } = await getAuthenticatedUserForTenant(parsed.data.tenantId, CASH_CLOSE);
    const result = await createCashSessionService(supabase).close(
      parsed.data.tenantId,
      parsed.data.sessionId,
      parsed.data.countedAmount,
      parsed.data.note || undefined,
    );
    return { success: true, result };
  } catch (err) {
    return failure(err, 'actionCloseCash');
  }
}

/** Fond de caisse par defaut (gerant). */
export async function actionSetDefaultFloat(
  tenantId: string,
  amount: number,
): Promise<{ success: true } | Fail> {
  const parsed = defaultFloatSchema.safeParse({ tenantId, amount });
  if (!parsed.success) return { success: false, error: 'Montant invalide' };
  try {
    const { supabase } = await getAuthenticatedUserForTenant(parsed.data.tenantId, CASH_CLOSE);
    await assertTenantServing(parsed.data.tenantId);
    await createCashSessionService(supabase).setDefaultFloat(
      parsed.data.tenantId,
      parsed.data.amount,
    );
    return { success: true };
  } catch (err) {
    return failure(err, 'actionSetDefaultFloat');
  }
}

/** Historique des sessions (gerant). */
export async function actionListCashSessions(
  tenantId: string,
): Promise<{ success: true; sessions: CashSessionRow[] } | Fail> {
  const parsed = z.string().uuid().safeParse(tenantId);
  if (!parsed.success) return { success: false, error: 'Donnees invalides' };
  try {
    const { supabase } = await getAuthenticatedUserForTenant(parsed.data, CASH_CLOSE);
    return {
      success: true,
      sessions: await createCashSessionService(supabase).listSessions(parsed.data),
    };
  } catch (err) {
    return failure(err, 'actionListCashSessions');
  }
}
