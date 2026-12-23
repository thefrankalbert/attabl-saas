import { NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { getTranslations } from 'next-intl/server';
import { CACHE_TAG_MENUS } from '@/lib/cache-tags';
import { logger } from '@/lib/logger';
import { pdfImportLimiter, getClientIp } from '@/lib/rate-limit';
import { verifyOrigin } from '@/lib/csrf';
import { createPdfImportService } from '@/services/pdf-import.service';
import { ServiceError, serviceErrorToStatus } from '@/services/errors';
import { createPlanEnforcementService } from '@/services/plan-enforcement.service';
import { getAuthenticatedUserWithTenant, AuthError } from '@/lib/auth/get-session';
import { assertTenantServing } from '@/lib/billing/assert-tenant-serving';
import type { Tenant } from '@/types/admin.types';
import type { PdfExtractedItem, PdfRefusal } from '@/services/pdf-import.service';
import { z } from 'zod';
import { MENU_PRICE_MAX, readMenuPrice } from '@/lib/utils/parse-price-text';
import { MENU_WITH_PRICE } from '@/lib/admin-roles';

// Bornes alignees sur l'extraction (pdf-import.service.ts) et le formulaire de
// plat (audit B6): ce chemin recoit la liste renvoyee par le navigateur, qui
// n'est pas une entree de confiance. `nullish`: l'apercu produit
// `description: null` pour un plat sans description (audit B5).
const pdfItemSchema = z.object({
  category: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(200),
  // B72 (contre-audit 2): un plat a 0 serait en vente gratuitement. La liste
  // vient du navigateur: un prix nul ou negatif est refuse ici aussi.
  price: z.number().finite().positive().max(MENU_PRICE_MAX),
  description: z.string().max(1000).nullish(),
});

const pdfItemsSchema = z.array(pdfItemSchema).min(1).max(500);

/**
 * Contre-audit 3: la liste vient du navigateur. Chaque prix est rejoue avec la
 * regle de la devise du restaurant de la SESSION (entier strictement positif
 * en francs CFA, dans la borne). Renvoie le premier prix refuse.
 */
function findRefusedPrice(
  items: Array<{ name: string; price: number }>,
  currency: string | null | undefined,
) {
  for (const item of items) {
    const reading = readMenuPrice(item.price, currency);
    if (!reading.ok) return { ...item, reason: reading.reason };
  }
  return null;
}

// Les textes affiches suivent la langue de l'interface (cookie NEXT_LOCALE).
const getT = () => getTranslations('errors.menuPdfImport');
// Meme libelle de refus de prix que l'apercu.
const getReasonT = () => getTranslations('menus.pdfNotImportedReason');

async function refuse(key: string, status = 400, init?: ResponseInit) {
  const t = await getT();
  return NextResponse.json({ error: t(key) }, { ...init, status });
}

/** Message du premier prix refuse par le schema. */
function schemaErrorKey(error: z.ZodError): string {
  const priceIssue = error.issues.find((issue) => issue.path.at(-1) === 'price');
  if (!priceIssue) return 'invalidData';
  return priceIssue.code === 'too_big' ? 'priceTooHigh' : 'priceMissing';
}

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

export async function POST(request: Request) {
  try {
    const originErr = verifyOrigin(request);
    if (originErr) return originErr;

    // 1. Rate limiting
    const ip = getClientIp(request);
    const { success: allowed } = await pdfImportLimiter.check(ip);
    if (!allowed) {
      return refuse('rateLimited', 429, { headers: { 'Retry-After': '60' } });
    }

    // 2. Authenticate user and derive tenant from session (not from header)
    const { tenantId, supabase } = await getAuthenticatedUserWithTenant(MENU_WITH_PRICE);
    // Coupure du restaurant: un import est une ecriture (403 + message via AuthError).
    await assertTenantServing(tenantId);

    // 3. Parse FormData
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return refuse('invalidRequest');
    }

    const action = formData.get('action');
    const menuId = formData.get('menuId');

    if (!menuId || typeof menuId !== 'string') {
      return refuse('invalidRequest');
    }

    // 4. Resolve tenant by ID from session (with plan info for limit checks)
    const { data: tenant, error: tenantError } = await supabase
      .from('tenants')
      .select(
        'id, name, slug, currency, subscription_plan, subscription_status, trial_ends_at, is_active, created_at',
      )
      .eq('id', tenantId)
      .single();

    if (tenantError || !tenant) {
      return refuse('restaurantNotFound', 404);
    }

    // SECURITY: verify the target menu belongs to the session tenant before
    // importing anything into it (no cross-tenant import via a foreign menuId).
    // Parity with the Excel import route (menu-import).
    const { data: menu } = await supabase
      .from('menus')
      .select('id')
      .eq('id', menuId)
      .eq('tenant_id', tenant.id)
      .maybeSingle();

    if (!menu) {
      return refuse('menuNotFound', 404);
    }

    const importService = createPdfImportService(supabase);
    const enforcement = createPlanEnforcementService(supabase);

    // --- Action: extract (preview only) --------------------
    if (action === 'extract') {
      const file = formData.get('file');

      if (!file || !(file instanceof File)) {
        return refuse('noFile');
      }

      // Validate file size
      if (file.size > MAX_FILE_SIZE) {
        return refuse('fileTooLarge');
      }

      // Validate file extension
      const fileName = file.name.toLowerCase();
      if (!fileName.endsWith('.pdf')) {
        return refuse('format');
      }

      const buffer = await file.arrayBuffer();
      const result = await importService.extractFromPdf(Buffer.from(buffer), tenant.currency);

      return NextResponse.json({
        success: true,
        items: result.items,
        pageCount: result.pageCount,
        textLength: result.textLength,
        // B71: carte lue en partie seulement, l'ecran le signale.
        truncated: result.truncated,
        // B72: plats non importes (prix refuse): l'ecran les nomme.
        notImported: result.notImported,
      });
    }

    // --- Action: import (with items JSON) ------------------
    const itemsJson = formData.get('items');

    if (!itemsJson || typeof itemsJson !== 'string') {
      // If no items JSON provided, try extracting from a file and importing directly
      const file = formData.get('file');

      if (!file || !(file instanceof File)) {
        return refuse('noFile');
      }

      if (file.size > MAX_FILE_SIZE) {
        return refuse('fileTooLarge');
      }

      const fileName = file.name.toLowerCase();
      if (!fileName.endsWith('.pdf')) {
        return refuse('format');
      }

      const buffer = await file.arrayBuffer();
      const extraction = await importService.extractFromPdf(Buffer.from(buffer), tenant.currency);

      if (extraction.items.length === 0) {
        const tm = await getTranslations('menus');
        return NextResponse.json({ error: tm('pdfNoData') }, { status: 400 });
      }
      // B72: sans apercu, des plats manqueraient a la carte sans que personne
      // le sache. On refuse tout et on dit lesquels.
      if (extraction.notImported.length > 0) {
        const tr = await getReasonT();
        const names = extraction.notImported
          .slice(0, 5)
          .map((r) => `${r.name} (${tr(r.reason, { price: r.price })})`)
          .join(', ');
        const t = await getT();
        return NextResponse.json({ error: t('pricesUnreadable', { names }) }, { status: 400 });
      }
      // B71: sans apercu, une carte lue en partie serait importee comme complete.
      if (extraction.truncated) {
        return refuse('tooLong');
      }

      // B72: meme porte que l'etape "import" avec apercu (prix > 0, bornes),
      // pour qu'aucun plat a 0 n'atteigne l'insertion par ce chemin non plus.
      const directItems = pdfItemsSchema.safeParse(extraction.items);
      if (!directItems.success) {
        return refuse(schemaErrorKey(directItems.error));
      }

      // Check plan limits before importing items
      await enforcement.canAddItems(tenant as Tenant, extraction.items.length);

      const result = await importService.importItems(tenant.id, menuId, extraction.items);

      revalidateTag(CACHE_TAG_MENUS, 'max');

      return NextResponse.json({
        success: true,
        ...result,
      });
    }

    // Parse the items JSON and validate with Zod
    let rawItems: unknown;
    try {
      rawItems = JSON.parse(itemsJson);
    } catch {
      return refuse('invalidData');
    }

    const parsed = pdfItemsSchema.safeParse(rawItems);
    if (!parsed.success) {
      // B72: un prix refuse a son propre message (que faire), pas "invalide".
      const t = await getT();
      return NextResponse.json(
        { error: t(schemaErrorKey(parsed.error)), details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const items = parsed.data as PdfExtractedItem[];
    const refused = findRefusedPrice(items, tenant.currency);
    if (refused) {
      const tr = await getReasonT();
      const t = await getT();
      const reason = tr(refused.reason, { price: String(refused.price) });
      return NextResponse.json(
        { error: t('priceRefused', { name: refused.name, reason }) },
        { status: 400 },
      );
    }

    // Check plan limits before importing items
    await enforcement.canAddItems(tenant as Tenant, items.length);

    const result = await importService.importItems(tenant.id, menuId, items);

    revalidateTag(CACHE_TAG_MENUS, 'max');

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof ServiceError) {
      // Refus du PDF: traduit. Les autres (limite de formule...) passent tels quels.
      const reason = (error.details as { reason?: PdfRefusal } | undefined)?.reason;
      if (reason) return refuse(reason, serviceErrorToStatus(error.code));
      if (error.details) {
        logger.error('PDF import ServiceError details', {
          code: error.code,
          details: error.details,
        });
      }
      return NextResponse.json(
        { error: error.message },
        { status: serviceErrorToStatus(error.code) },
      );
    }
    logger.error('PDF import error', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
