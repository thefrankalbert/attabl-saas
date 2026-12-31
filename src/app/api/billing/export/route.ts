import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { isMfaSatisfied, MFA_REQUIRED_CODE, MFA_REQUIRED_MESSAGE } from '@/lib/auth/mfa-assurance';
import { readTenantSlug } from '@/lib/auth/tenant-header';
import { resolveLiveMember } from '@/lib/auth/resolve-admin-permission';
import { meetsRequirement } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';
import { getTenant } from '@/lib/cache';
import { logger } from '@/lib/logger';
import { dataExportLimiter, getClientIp } from '@/lib/rate-limit';
import { isTenantServing } from '@/lib/billing/tenant-lock';
import { trialExportOpenUntil } from '@/lib/billing/trial-end-window';
import { dataExportQuerySchema } from '@/lib/validations/data-export.schema';
import { resolveTenantTimezone } from '@/lib/timezones';
import { createDataExportService } from '@/services/data-export.service';
import { ServiceError, serviceErrorToStatus } from '@/services/errors';

/**
 * GET /api/billing/export?type=orders|menu[&format=csv|table]
 *
 * `format=table` rend les memes lignes que le CSV en JSON (le navigateur en fait
 * le PDF); sans `format`, le fichier CSV, inchange.
 *
 * Le proprietaire telecharge ses commandes et sa carte en CSV: depuis les
 * Reglages tant que l'acces est ouvert (abonnement ou essai en cours), depuis
 * la page abonnement pendant les 3 jours qui suivent le gel d'un essai
 * (lib/billing/trial-end-window.ts). Hors de ces deux cas: 403.
 * Tenant tire du sous-domaine (x-tenant-slug injecte par le proxy), jamais du
 * client; droits `billing.manage` ENTIER (celui qui paie) ET `reports.money`
 * (la lecture de l'historique des commandes est fermee en base sans lui, L2-B).
 */
export async function GET(request: Request) {
  const { success: allowed } = await dataExportLimiter.check(getClientIp(request));
  if (!allowed) {
    return NextResponse.json(
      { error: 'Too many requests' },
      { status: 429, headers: { 'Retry-After': '60' } },
    );
  }

  const params = new URL(request.url).searchParams;
  const parsed = dataExportQuerySchema.safeParse({
    type: params.get('type'),
    format: params.get('format') ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: 'Export inconnu' }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  }
  if (!(await isMfaSatisfied(supabase, user))) {
    return NextResponse.json(
      { error: MFA_REQUIRED_MESSAGE, code: MFA_REQUIRED_CODE },
      { status: 403 },
    );
  }

  const tenantSlug = readTenantSlug(await headers()).slug;
  const tenant = tenantSlug ? await getTenant(tenantSlug) : null;
  if (!tenant) {
    return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
  }
  const member = await resolveLiveMember(supabase, user.id, tenant.id);
  if (!member) {
    return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
  }
  if (
    !meetsRequirement(member.levels, 'billing.manage') ||
    !meetsRequirement(member.levels, 'reports.money')
  ) {
    return NextResponse.json(
      { error: 'Droits insuffisants pour exporter', code: 'INSUFFICIENT_RIGHTS' },
      { status: 403 },
    );
  }
  if (!isTenantServing(tenant) && !trialExportOpenUntil(tenant)) {
    return NextResponse.json(
      { error: "L'export n'est pas ouvert", code: 'EXPORT_CLOSED' },
      { status: 403 },
    );
  }

  const currency = tenant.currency || 'XAF';
  const basename = `${tenant.slug}-${parsed.data.type === 'orders' ? 'commandes' : 'carte'}`;
  try {
    if (parsed.data.format === 'table') {
      const table = await createDataExportService(supabase).exportTable(
        tenant.id,
        parsed.data.type,
        currency,
      );
      return NextResponse.json(
        { ...table, currency, restaurantName: tenant.name, basename },
        { headers: { 'Cache-Control': 'no-store' } },
      );
    }
    const csv = await createDataExportService(supabase).exportCsv(
      tenant.id,
      parsed.data.type,
      currency,
      resolveTenantTimezone(tenant),
    );
    const filename = `${basename}.csv`;
    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof ServiceError) {
      logger.error('Data export failed', error, { tenantId: tenant.id });
      return NextResponse.json(
        { error: 'Export impossible' },
        { status: serviceErrorToStatus(error.code) },
      );
    }
    logger.error('Data export failed', error, { tenantId: tenant.id });
    return NextResponse.json({ error: 'Export impossible' }, { status: 500 });
  }
}
