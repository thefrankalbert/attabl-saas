'use client';

import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowRight01Icon, Invoice01Icon, Loading03Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { PriceStacked } from '@/components/tenant/PriceStacked';

interface OrderDetailAmountsProps {
  /** Montants non rendus par la base (commande de plus de 24 heures). */
  amountsHidden: boolean;
  /** Sous-total et total, deja mis en forme dans la devise affichee. */
  subtotal: string;
  total: string;
  downloadingReceipt: boolean;
  onDownloadReceipt: () => void;
}

/**
 * Bloc "montants" de la fiche d'une commande du convive : sous-total, total et
 * recu. Quand la base ne rend plus les montants, une phrase, jamais un "0".
 */
export function OrderDetailAmounts({
  amountsHidden,
  subtotal,
  total,
  downloadingReceipt,
  onDownloadReceipt,
}: OrderDetailAmountsProps) {
  const t = useTranslations('tenant');
  return (
    <>
      {/* Summary. Montants non rendus (plus de 24 heures) : une phrase, pas un "0". */}
      {amountsHidden && (
        <p className="rounded-[var(--radius-card)] border border-[var(--color-divider)] bg-white px-4 py-3.5 text-[13px] text-[var(--color-ink-muted)]">
          {t('amountsHiddenAfterDay')}
        </p>
      )}
      {!amountsHidden && (
        <>
          <section className="rounded-[var(--radius-card)] border border-[var(--color-divider)] bg-white px-4 py-3.5">
            <div className="flex items-center justify-between py-[5px]">
              <span className="text-[13px] text-[var(--color-ink-muted)]">{t('subtotal')}</span>
              <PriceStacked
                value={subtotal}
                numClass="text-[13px] font-medium text-[var(--color-ink-2)]"
              />
            </div>
            <div className="mt-1 border-t border-[var(--color-divider)] pt-3">
              <div className="flex items-center justify-between">
                <span className="text-[14px] font-semibold tracking-[-0.2px] text-[var(--color-ink)]">
                  {t('total')}
                </span>
                <PriceStacked
                  value={total}
                  numClass="text-[18px] font-bold text-[var(--color-ink)]"
                />
              </div>
            </div>
          </section>

          {/* Receipt download */}
          <Button
            variant="ghost"
            onClick={onDownloadReceipt}
            disabled={downloadingReceipt}
            className="flex h-auto w-full items-center justify-start gap-3 rounded-[var(--radius-card)] border border-[var(--color-divider)] bg-white px-4 py-3.5 hover:bg-[var(--color-surface-alt)]"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-search)] bg-[var(--color-surface-alt)]">
              {downloadingReceipt ? (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  size={18}
                  strokeWidth={1.5}
                  className="h-[18px] w-[18px] animate-spin text-[var(--color-ink-muted)]"
                />
              ) : (
                <HugeiconsIcon
                  icon={Invoice01Icon}
                  size={18}
                  strokeWidth={1.5}
                  className="h-[18px] w-[18px] text-[var(--color-ink-2)]"
                />
              )}
            </span>
            <span className="flex-1 text-left text-[13.5px] font-semibold text-[var(--color-ink)]">
              {t('downloadReceipt')}
            </span>
            <HugeiconsIcon
              icon={ArrowRight01Icon}
              size={18}
              strokeWidth={1.5}
              className="h-[18px] w-[18px] shrink-0 text-[var(--color-ink-soft)]"
            />
          </Button>
        </>
      )}
    </>
  );
}
