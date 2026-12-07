import { createAdminClient } from '@/lib/supabase/admin';
import { NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { z } from 'zod';
import { adminResetLimiter, getClientIp } from '@/lib/rate-limit';
import { verifyOrigin } from '@/lib/csrf';
import { getAuthenticatedUserWithTenant, AuthError } from '@/lib/auth/get-session';
import {
  FENETRE_SENSIBLE_SECONDES,
  refusPlateforme,
  verifierSessionPlateforme,
} from '@/lib/auth/session-plateforme';
import { tenantLockResponse } from '@/lib/billing/tenant-lock-response';
import { createAuditService } from '@/services/audit.service';

/**
 * Reset API - lets the OWNER wipe orders (paid ones included, with their
 * payments history), stock movements or coupon counters.
 * Requires typing a confirmation phrase for safety.
 *
 * Owner only (decision 2026-11-09): only the owner touches the money history.
 * An admin used to pass, with no fine permission to remove from him.
 */

const CONFIRMATION_PHRASE = 'CONFIRMER SUPPRESSION';

const resetSchema = z.object({
  resetType: z.enum(['orders', 'statistics', 'all']),
  confirmationText: z.string(),
});

export async function POST(request: Request) {
  try {
    const originErr = verifyOrigin(request);
    if (originErr) return originErr;

    // Rate limiting
    const ip = getClientIp(request);
    const { success: allowed } = await adminResetLimiter.check(ip);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Trop de requetes. Reessayez plus tard.' },
        { status: 429, headers: { 'Retry-After': '60' } },
      );
    }

    // 1. Auth + tenant from session (IDOR prevention)
    const { tenantId, user, isOwner, postes, estProprietaireVirtuel, supabase } =
      await getAuthenticatedUserWithTenant();

    // 2. Only the owner can reset (un super_admin est resolu en proprietaire virtuel)
    if (!isOwner) {
      return NextResponse.json(
        {
          error: 'Seul le proprietaire du restaurant peut effectuer cette action.',
        },
        { status: 403 },
      );
    }

    // Proprietaire VIRTUEL (super administrateur non membre): la remise a zero
    // exige un code TOTP de moins de 15 minutes (403 `reverification_requise`,
    // l'interface ouvre alors la boite de saisie du code et rejoue la demande).
    if (estProprietaireVirtuel) {
      const verdict = await verifierSessionPlateforme(supabase, user, {
        recentWithinSeconds: FENETRE_SENSIBLE_SECONDES,
      });
      if (!verdict.ok)
        return NextResponse.json(await refusPlateforme(verdict.raison), { status: 403 });
    }

    // Coupure du restaurant: la remise a zero efface des donnees, c'est une ecriture.
    const locked = await tenantLockResponse(tenantId);
    if (locked) return locked;

    const adminSupabase = createAdminClient();

    // 3. Parse and validate input
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Corps de requete invalide' }, { status: 400 });
    }
    const parseResult = resetSchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json({ error: 'Données invalides' }, { status: 400 });
    }

    const { resetType, confirmationText } = parseResult.data;

    // 4. Verify confirmation phrase
    if (confirmationText.trim() !== CONFIRMATION_PHRASE) {
      return NextResponse.json(
        {
          error: `Texte de confirmation incorrect. Veuillez taper exactement : "${CONFIRMATION_PHRASE}"`,
        },
        { status: 400 },
      );
    }

    // Trace d'audit OBLIGATOIRE, ecrite AVANT l'effacement (audit d'equipe du
    // 2026-11-27, T360-21): si elle ne peut pas etre ecrite, rien n'est efface.
    // La remise a zero supprime des commandes et leurs paiements: elle ne doit
    // jamais passer sans laisser qui et quand.
    const audit = createAuditService(adminSupabase, {
      tenantId,
      userId: user.id,
      userEmail: user.email ?? undefined,
      userRole: postes.join('+'),
    });
    try {
      await audit.logOrThrow({
        action: 'delete',
        entityType: 'order',
        metadata: { operation: 'reset_tenant_data', phase: 'demandee', resetType },
      });
    } catch {
      return NextResponse.json(
        { error: "La remise a zero n'a pas ete faite: la trace d'audit n'a pas pu etre ecrite." },
        { status: 500 },
      );
    }

    // tenantId already derived from session above.
    // Single atomic SQL transaction via the reset_tenant_data RPC.
    // Replaces the previous 3-4 batched JS deletes that could leave the
    // tenant in a partial state if the Vercel function runtime timed out
    // between batches (order_items orphaned, coupon counters not reset,
    // etc.). See migration 20260421000000_admin_reset_rpc.sql.
    const { data: resetResult, error: rpcError } = await adminSupabase.rpc('reset_tenant_data', {
      p_tenant_id: tenantId,
      p_reset_type: resetType,
    });

    if (rpcError) {
      logger.error('Reset RPC failed', rpcError, { tenantId, resetType, userId: user.id });
      return NextResponse.json(
        { error: 'Erreur lors de la reinitialisation des donnees' },
        { status: 500 },
      );
    }

    const summary = (resetResult || {}) as {
      orders_deleted?: number;
      items_deleted?: number;
      movements_deleted?: number;
      coupons_reset?: number;
    };

    logger.info('Reset completed', {
      tenantId,
      resetType,
      userId: user.id,
      ...summary,
    });

    // Bilan chiffre (la demande est deja tracee ci-dessus).
    await audit.log({
      action: 'delete',
      entityType: 'order',
      metadata: {
        operation: 'reset_tenant_data',
        phase: 'effectuee',
        resetType,
        ordersDeleted: summary.orders_deleted ?? 0,
        itemsDeleted: summary.items_deleted ?? 0,
        movementsDeleted: summary.movements_deleted ?? 0,
        couponsReset: summary.coupons_reset ?? 0,
      },
    });

    switch (resetType) {
      case 'orders':
        return NextResponse.json({
          success: true,
          message: `${summary.orders_deleted ?? 0} commandes supprimées avec succès.`,
          resetType,
        });

      case 'statistics': {
        const n = summary.orders_deleted ?? 0;
        return NextResponse.json({
          success: true,
          message:
            n > 0
              ? `${n} commandes livrées/annulées supprimées. Les commandes en cours sont conservées.`
              : 'Aucune commande livrée/annulée à supprimer.',
          resetType,
        });
      }

      case 'all':
        return NextResponse.json({
          success: true,
          message: `Réinitialisation complète effectuée : ${summary.orders_deleted ?? 0} commandes, mouvements de stock et compteurs de coupons réinitialisés.`,
          resetType,
        });
    }
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status },
      );
    }
    logger.error('Reset API error', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
