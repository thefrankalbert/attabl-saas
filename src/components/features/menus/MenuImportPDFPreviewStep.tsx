'use client';

import { Fragment } from 'react';
import { useTranslations } from 'next-intl';
import { useItemTermParams } from '@/hooks/useItemTermParams';
import { HugeiconsIcon } from '@hugeicons/react';
import { Alert02Icon, CheckmarkCircle02Icon, Delete02Icon } from '@hugeicons/core-free-icons';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemSeparator,
  ItemTitle,
} from '@/components/ui/item';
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
        <Alert role="status" className="text-status-warning [&>svg]:text-status-warning">
          <HugeiconsIcon size={16} icon={Alert02Icon} strokeWidth={1.5} />
          <AlertDescription>{t('pdfTruncatedWarning')}</AlertDescription>
        </Alert>
      )}

      {/* Scrollable item list */}
      <ItemGroup className="max-h-80 overflow-y-auto">
        {extractedItems.map((item, index) => (
          <Fragment key={`${item.category}-${item.name}-${index}`}>
            {index > 0 && <ItemSeparator />}
            <Item role="listitem" size="sm" className="flex-nowrap items-start px-0">
              <ItemContent className="min-w-0">
                <Badge variant="secondary" className="w-fit">
                  {item.category}
                </Badge>
                <ItemTitle className="break-words">{item.name}</ItemTitle>
                {item.description && (
                  <ItemDescription className="line-clamp-none">{item.description}</ItemDescription>
                )}
              </ItemContent>
              <ItemActions>
                <span className="text-sm font-medium tabular-nums">{formatPrice(item.price)}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => removeItem(index)}
                  className="hover:text-status-error"
                  title={tc('delete')}
                  aria-label={tc('delete')}
                >
                  <HugeiconsIcon size={16} icon={Delete02Icon} strokeWidth={1.5} />
                </Button>
              </ItemActions>
            </Item>
          </Fragment>
        ))}
      </ItemGroup>

      {/* Plats lus mais tous refuses: le dire, au lieu de "aucune donnee extraite". */}
      {extractedItems.length === 0 && (
        <p className="text-sm text-app-text-secondary text-center py-4">
          {notImported.length > 0 ? t('pdfAllRefused') : t('pdfNoData')}
        </p>
      )}

      {/* B72: plats au prix refuse, jamais importes (ils seraient en vente a 0). */}
      {notImported.length > 0 && (
        <Alert role="note" className="[&>svg]:text-status-warning">
          <HugeiconsIcon size={16} icon={Alert02Icon} strokeWidth={1.5} />
          <AlertTitle className="text-status-warning">
            {t('pdfNotImportedTitle', { count: notImported.length, ...itemTerms })}
          </AlertTitle>
          <AlertDescription>
            <p>{t('pdfNotImportedHelp')}</p>
            <ul className="mt-2 space-y-1">
              {notImported.map((item, index) => (
                <li key={`${item.name}-${index}`} className="break-words">
                  <span className="font-medium">{item.name}</span>
                  {' : '}
                  {t(`pdfNotImportedReason.${item.reason}`, { price: item.price || '-' })}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      {/* Action buttons */}
      <DialogFooter className="gap-2 sm:gap-0">
        <Button type="button" variant="ghost" onClick={handleBackToUpload}>
          {t('cancel')}
        </Button>
        <Button variant="default" disabled={extractedItems.length === 0} onClick={handleImport}>
          <HugeiconsIcon size={16} icon={CheckmarkCircle02Icon} strokeWidth={1.5} />
          {t('pdfConfirmImport')}
        </Button>
      </DialogFooter>
    </>
  );
}
