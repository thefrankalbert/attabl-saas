'use client';

import { useState } from 'react';
import { format } from 'date-fns';
import { useLocale, useTranslations } from 'next-intl';
import { logger } from '@/lib/logger';
import { PAYMENT_META, STATUS_META } from '@/components/admin/dashboard/orders-table.constants';
import {
  buildBillingPdf,
  type BillingExportKind,
  type BillingTableResponse,
} from '@/lib/billing/export-pdf';
import type { ExportFormat } from '@/lib/pdf/table-pdf';
import type { OrderStatus, PaymentStatus } from '@/types/admin.types';

/** `forbidden`: droits insuffisants (403 de la route); `error`: tout le reste. */
export type BillingExportOutcome = 'ok' | 'forbidden' | 'error';

/**
 * Telechargement des exports de GET /api/billing/export, en PDF (les lignes
 * `format=table` mises en page ici) ou en CSV (le fichier de la route). Par
 * fetch: un refus (403, 429...) rend un resultat, jamais un fichier
 * "telecharge" qui contiendrait la reponse d'erreur.
 */
export function useBillingExport() {
  const t = useTranslations('billingExport');
  const tOrders = useTranslations('orders');
  const tAdmin = useTranslations('admin');
  const locale = useLocale();
  const [pending, setPending] = useState<{ kind: BillingExportKind; format: ExportFormat } | null>(
    null,
  );

  const fail = async (res: Response): Promise<BillingExportOutcome> => {
    const body = (await res.json().catch(() => null)) as { code?: string } | null;
    return body?.code === 'INSUFFICIENT_RIGHTS' ? 'forbidden' : 'error';
  };

  const save = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const run = async (
    kind: BillingExportKind,
    exportFormat: ExportFormat,
  ): Promise<BillingExportOutcome> => {
    setPending({ kind, format: exportFormat });
    try {
      if (exportFormat === 'csv') {
        const res = await fetch(`/api/billing/export?type=${kind}`);
        if (!res.ok) return await fail(res);
        save(
          await res.blob(),
          /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ??
            `${kind}.csv`,
        );
        return 'ok';
      }
      const res = await fetch(`/api/billing/export?type=${kind}&format=table`);
      if (!res.ok) return await fail(res);
      const data = (await res.json()) as BillingTableResponse;
      const { doc, filename } = await buildBillingPdf(
        kind,
        data,
        {
          title: t(kind === 'orders' ? 'ordersTitle' : 'menuTitle'),
          generatedOn: t('generatedOn', { date: format(new Date(), 'dd/MM/yyyy HH:mm') }),
          count: t('count', { count: data.rows.length }),
          truncated: t('truncated'),
          yes: t('yes'),
          no: t('no'),
          columns: Object.fromEntries(
            [
              'order',
              'date',
              'status',
              'payment',
              'method',
              'subtotal',
              'tip',
              'total',
              'item',
              'category',
              'description',
              'price',
              'available',
            ].map((key) => [key, t(`col_${key}`)]),
          ),
          status: (v) => {
            const meta = STATUS_META[v as OrderStatus];
            return meta ? tOrders(meta.labelKey) : v;
          },
          payment: (v) => {
            const meta = PAYMENT_META[v as PaymentStatus];
            return meta ? tAdmin(meta.labelKey) : v;
          },
        },
        locale,
      );
      doc.save(filename);
      return 'ok';
    } catch (err: unknown) {
      logger.error('Billing export failed', err);
      return 'error';
    } finally {
      setPending(null);
    }
  };

  return { pending, run };
}
