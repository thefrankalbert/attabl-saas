import { createAdminClient } from '@/lib/supabase/admin';
import { readTenantSlug } from '@/lib/auth/tenant-header';
import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { logger } from '@/lib/logger';
import { orderPreviewSchema } from '@/lib/validations/order.schema';
import { orderLimiter, orderIpLimiter, getClientIp } from '@/lib/rate-limit';
import { rateLimitSubject } from '@/lib/rate-limit-subject';
import { createOrderService } from '@/services/order.service';
import { ServiceError, serviceErrorToStatus } from '@/services/errors';
import { verifyOrigin } from '@/lib/csrf';

const FALLBACK_ERRORS: Record<string, string> = {
  rateLimited: 'Trop de requetes. Reessayez plus tard.',
  tenantNotIdentified: 'Tenant non identifie',
  invalidRequestBody: 'Corps de requete invalide',
  invalidOrderData: 'Donnees de commande invalides',
  serverError: 'Erreur serveur',
};

export async function POST(request: Request) {
  try {
    const originError = verifyOrigin(request);
    if (originError) return originError;

    const headersList = await headers();
    const tenantSlug = readTenantSlug(headersList).slug;
    if (!tenantSlug) {
      return NextResponse.json({ error: FALLBACK_ERRORS.tenantNotIdentified }, { status: 400 });
    }

    // D8: filet par (IP, restaurant) avant de lire le corps ; la limite
    // historique s'applique a l'appareil plus bas. Les deux doivent passer.
    // Cles PREFIXEES 'preview:' : l'apercu a ses propres compteurs et ne
    // consomme pas ceux de la creation de commande (une commande convive ne
    // coute pas deux ou trois jetons).
    const ip = getClientIp(request);
    const rateLimited = () =>
      NextResponse.json(
        { error: FALLBACK_ERRORS.rateLimited },
        { status: 429, headers: { 'Retry-After': '60' } },
      );
    if (!(await orderIpLimiter.check(`preview:${ip}:${tenantSlug}`)).success) return rateLimited();

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: FALLBACK_ERRORS.invalidRequestBody }, { status: 400 });
    }

    const parseResult = orderPreviewSchema.safeParse(body);
    if (!parseResult.success) {
      const details = parseResult.error.issues.map((issue) => issue.message);
      return NextResponse.json(
        { error: FALLBACK_ERRORS.invalidOrderData, details },
        { status: 400 },
      );
    }

    const subject = rateLimitSubject(parseResult.data.device_id, ip);
    if (!(await orderLimiter.check(`preview:${tenantSlug}:${subject}`)).success)
      return rateLimited();

    const adminSupabase = createAdminClient();
    const orderService = createOrderService(adminSupabase);
    const tenant = await orderService.validateTenant(tenantSlug);
    const preview = await orderService.previewOrderItems(tenant.id, parseResult.data.items);

    return NextResponse.json({
      valid: preview.valid,
      issues: preview.issues,
      invalidItemIds: preview.invalidItemIds,
      validatedSubtotal: preview.validatedSubtotal,
    });
  } catch (error) {
    if (error instanceof ServiceError) {
      return NextResponse.json(
        // `details` d'une erreur interne porte l'erreur brute de la base.
        {
          error: error.message,
          ...(error.code === 'VALIDATION' ? { details: error.details } : {}),
        },
        { status: serviceErrorToStatus(error.code) },
      );
    }
    logger.error('Order preview API error', error);
    return NextResponse.json({ error: FALLBACK_ERRORS.serverError }, { status: 500 });
  }
}
