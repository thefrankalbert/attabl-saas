'use client';

import { useTranslations } from 'next-intl';
import { useItemTermParams } from '@/hooks/useItemTermParams';
import { HugeiconsIcon } from '@hugeicons/react';
import { Alert02Icon, CheckmarkCircle02Icon, Delete02Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import {
  formatPrice,
  type PdfExtractedItem,
  type PdfNotImportedItem,
} from './menu-import-pdf.types';

interface MenuImportPDFPreviewStepProps {
  extractedItems: PdfExtractedItem[];
  /** B72: plats au prix refuse, qui ne seront PAS importes. */
  notImported: PdfNotImportedItem[];
  /** B71: seule la premiere partie de la carte a ete lue. */
  truncated: boolean;
  removeItem: (index: number) => void;
  handleImport: () => void;
  handleBackToUpload: () => void;
}

export function MenuImportPDFPreviewStep({
  extractedItems,
  notImported,
  truncated,
  removeItem,
  handleImport,
  handleBackToUpload,
}: MenuImportPDFPreviewStepProps) {
  const t = useTranslations('menus');
  const itemTerms = useItemTermParams();
  const tc = useTranslations('common');

  return (
    <>
      <div className="space-y-2">
        <p className="text-sm font-medium text-app-text">{t('pdfPreview')}</p>
        <p className="text-xs text-app-text-secondary">{t('pdfPreviewDesc')}</p>
        {extractedItems.length > 0 && (
          <p className="text-xs text-accent font-medium">
            {t('pdfExtracted', { count: extractedItems.length, ...itemTerms })}
          </p>
        )}
      </div>

      {/* B71: encadre persistant dans l'apercu (un toast couvrait la liste a 375 px). */}
      {truncated && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-app-border bg-status-warning-bg px-4 py-3 text-sm text-status-warning"
        >
          <HugeiconsIcon
            size={16}
            icon={Alert02Icon}
            strokeWidth={1.5}
            className="mt-0.5 shrink-0"
          />
          <p>{t('pdfTruncatedWarning')}</p>
        </div>
      )}

      {/* Scrollable item list */}
      <div className="max-h-80 overflow-y-auto rounded-xl border border-app-border divide-y divide-app-border">
        {extractedItems.map((item, index) => (
          <div
            key={`${item.category}-${item.name}-${index}`}
            className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-app-hover transition-colors"
          >
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium uppercase tracking-wider text-accent bg-accent/5 px-1.5 py-0.5 rounded">
                  {item.category}
                </span>
              </div>
              <p className="text-sm font-medium text-app-text mt-1 break-words">{item.name}</p>
              {item.description && (
                <p className="text-xs text-app-text-secondary mt-0.5">{item.description}</p>
              )}
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <span className="text-sm font-semibold text-app-text tabular-nums">
                {formatPrice(item.price)}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => removeItem(index)}
                className="p-1 h-auto w-auto text-app-text-muted hover:text-status-error hover:bg-status-error/10"
                title={tc('delete')}
                aria-label={tc('delete')}
              >
                <HugeiconsIcon size={14} icon={Delete02Icon} strokeWidth={1.5} />
              </Button>
            </div>
          </div>
        ))}
      </div>

      {/* Plats lus mais tous refuses: le dire, au lieu de "aucune donnee extraite". */}
      {extractedItems.length === 0 && (
        <p className="text-sm text-app-text-secondary text-center py-4">
          {notImported.length > 0 ? t('pdfAllRefused') : t('pdfNoData')}
        </p>
      )}

      {/* B72: plats au prix refuse, jamais importes (ils seraient en vente a 0). */}
      {notImported.length > 0 && (
        <div className="rounded-xl border border-app-border bg-status-warning-bg px-4 py-3">
          <p className="flex items-center gap-2 text-sm font-medium text-status-warning">
            <HugeiconsIcon size={16} icon={Alert02Icon} strokeWidth={1.5} className="shrink-0" />
            {t('pdfNotImportedTitle', { count: notImported.length, ...itemTerms })}
          </p>
          <p className="mt-1 text-xs text-app-text-secondary">{t('pdfNotImportedHelp')}</p>
          <ul className="mt-2 space-y-1">
            {notImported.map((item, index) => (
              <li key={`${item.name}-${index}`} className="text-xs text-app-text break-words">
                <span className="font-medium">{item.name}</span>
                {' : '}
                {t(`pdfNotImportedReason.${item.reason}`, { price: item.price || '-' })}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Action buttons */}
      <div className="flex justify-end gap-3 pt-4 border-t border-app-border">
        <Button type="button" variant="ghost" onClick={handleBackToUpload}>
          {t('cancel')}
        </Button>
        <Button
          variant="default"
          disabled={extractedItems.length === 0}
          onClick={handleImport}
          className="gap-2 rounded-xl"
        >
          <HugeiconsIcon size={16} icon={CheckmarkCircle02Icon} strokeWidth={1.5} />
          {t('pdfConfirmImport')}
        </Button>
      </div>
    </>
  );
}
