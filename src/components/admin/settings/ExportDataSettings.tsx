'use client';

import { useTranslations } from 'next-intl';
import { SettingsGroup } from '@/components/admin/shared/SettingRow';
import { ExportFormatButtons } from '@/components/admin/shared/ExportFormatButtons';
import { toast } from 'sonner';
import { Download01Icon } from '@hugeicons/core-free-icons';
import { usePermissions } from '@/hooks/usePermissions';
import { useBillingExport } from '@/hooks/useBillingExport';

/**
 * Telecharge l'export de GET /api/billing/export, au choix en PDF (principal) ou
 * en CSV. Un refus (403, 429...) donne un message, jamais un fichier.
 * Meme regle que la route: `billing.manage` ET `reports.money`, sinon rien n'est affiche.
 */
export function ExportDataSettings() {
  const t = useTranslations('admin.settings');
  const tBilling = useTranslations('billingExport');
  const { can } = usePermissions();
  const { pending, run } = useBillingExport();

  if (!can('billing.manage') || !can('reports.money')) return null;

  return (
    <SettingsGroup icon={Download01Icon} title={t('exportTitle')} description={t('exportDesc')}>
      <div className="flex flex-col gap-3 pt-3">
        {(['menu', 'orders'] as const).map((kind) => {
          const label = t(kind === 'menu' ? 'exportMenu' : 'exportOrders');
          return (
            <div key={kind} className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-app-text">{label}</span>
              <ExportFormatButtons
                label={label}
                busy={pending?.kind === kind ? pending.format : null}
                disabled={pending !== null}
                onExport={async (format) => {
                  const outcome = await run(kind, format);
                  if (outcome !== 'ok') {
                    toast.error(
                      outcome === 'forbidden'
                        ? t('exportForbidden')
                        : outcome === 'too_large'
                          ? tBilling('pdfTooLarge')
                          : t('exportError'),
                    );
                  }
                }}
              />
            </div>
          );
        })}
      </div>
    </SettingsGroup>
  );
}
