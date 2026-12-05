'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { SettingsGroup } from '@/components/admin/shared/SettingRow';
import { toast } from 'sonner';
import { HugeiconsIcon } from '@hugeicons/react';
import { Download01Icon, Loading03Icon } from '@hugeicons/core-free-icons';
import { usePermissions } from '@/hooks/usePermissions';

type ExportKind = 'menu' | 'orders';

/**
 * Telecharge le CSV de GET /api/billing/export. Par fetch: un refus (403, 429...)
 * donne un message, jamais un fichier "telecharge" qui contiendrait l'erreur.
 * Meme regle que la route: `billing.manage` ET `reports.money`, sinon rien n'est affiche.
 */
export function ExportDataSettings() {
  const t = useTranslations('admin.settings');
  const { can } = usePermissions();
  const [current, setCurrent] = useState<ExportKind | null>(null);

  if (!can('billing.manage') || !can('reports.money')) return null;

  const run = async (kind: ExportKind) => {
    setCurrent(kind);
    try {
      const res = await fetch(`/api/billing/export?type=${kind}`);
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { code?: string } | null;
        toast.error(t(body?.code === 'INSUFFICIENT_RIGHTS' ? 'exportForbidden' : 'exportError'));
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download =
        /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ??
        `${kind}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error(t('exportError'));
    } finally {
      setCurrent(null);
    }
  };

  return (
    <SettingsGroup icon={Download01Icon} title={t('exportTitle')} description={t('exportDesc')}>
      <div className="flex flex-col gap-2 pt-3 sm:flex-row">
        {(['menu', 'orders'] as const).map((kind) => (
          <Button
            key={kind}
            type="button"
            variant="outline"
            size="sm"
            disabled={current !== null}
            onClick={() => void run(kind)}
          >
            {current === kind ? (
              <HugeiconsIcon
                icon={Loading03Icon}
                strokeWidth={1.5}
                size={16}
                className="animate-spin motion-reduce:animate-none"
              />
            ) : (
              <HugeiconsIcon icon={Download01Icon} strokeWidth={1.5} size={16} />
            )}
            {t(kind === 'menu' ? 'exportMenu' : 'exportOrders')}
          </Button>
        ))}
      </div>
    </SettingsGroup>
  );
}
