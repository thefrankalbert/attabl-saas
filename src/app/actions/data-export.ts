'use server';

import { getAuthenticatedUserWithTenant, AuthError } from '@/lib/auth/get-session';
import { dataExportKindSchema } from '@/lib/validations/data-export.schema';
import { createDataExportService } from '@/services/data-export.service';
import { logger } from '@/lib/logger';

type ExportResult =
  { success: true; filename: string; csv: string } | { success: false; error: string };

/**
 * Exporte la carte ou les commandes du restaurant de la SESSION en CSV.
 * Lecture seule: pas de coupure `assertTenantServing`, le restaurateur doit
 * pouvoir exporter meme quand son restaurant est gele (CGU, article 5).
 * Le `tenant_id` vient de la session, jamais du client.
 */
export async function actionExportData(kind: string): Promise<ExportResult> {
  const parsed = dataExportKindSchema.safeParse(kind);
  if (!parsed.success) return { success: false, error: 'Export inconnu' };
  try {
    const { tenantId, supabase } = await getAuthenticatedUserWithTenant('settings.edit');
    const service = createDataExportService(supabase);
    const day = new Date().toISOString().slice(0, 10);
    if (parsed.data === 'menu') {
      return { success: true, filename: `carte-${day}.csv`, csv: await service.menuCsv(tenantId) };
    }
    return {
      success: true,
      filename: `commandes-${day}.csv`,
      csv: await service.ordersCsv(tenantId),
    };
  } catch (err) {
    if (err instanceof AuthError) {
      return {
        success: false,
        error: err.status === 401 ? 'Non authentifie' : 'Permissions insuffisantes',
      };
    }
    logger.error('actionExportData failed', { err });
    return { success: false, error: 'Export impossible' };
  }
}
