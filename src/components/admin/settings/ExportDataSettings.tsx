'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { Download, Loader2 } from 'lucide-react';
import { actionExportData } from '@/app/actions/data-export';
import type { DataExportKind } from '@/lib/validations/data-export.schema';

/** Telecharge un CSV genere par le serveur (lien temporaire, revoque aussitot). */
function download(filename: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ExportDataSettings() {
  const t = useTranslations('admin.settings');
  const [isPending, startTransition] = useTransition();
  const [current, setCurrent] = useState<DataExportKind | null>(null);

  const run = (kind: DataExportKind) => {
    setCurrent(kind);
    startTransition(async () => {
      const result = await actionExportData(kind);
      if (result.success) download(result.filename, result.csv);
      else toast.error(t('exportError'));
      setCurrent(null);
    });
  };

  return (
    <section className="rounded-xl border border-app-border bg-app-card p-4 sm:p-5">
      <h2 className="text-sm font-semibold text-app-text mb-1">{t('exportTitle')}</h2>
      <p className="text-xs text-app-text-secondary mb-5">{t('exportDesc')}</p>
      <div className="flex flex-col gap-3 sm:flex-row">
        {(['menu', 'orders'] as const).map((kind) => (
          <Button
            key={kind}
            type="button"
            variant="outline"
            size="sm"
            disabled={isPending}
            onClick={() => run(kind)}
            className="min-h-[44px] justify-center gap-2"
          >
            {isPending && current === kind ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            {t(kind === 'menu' ? 'exportMenu' : 'exportOrders')}
          </Button>
        ))}
      </div>
    </section>
  );
}
