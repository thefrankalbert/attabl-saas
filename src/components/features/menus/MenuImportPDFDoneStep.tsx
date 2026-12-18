'use client';

import { useTranslations } from 'next-intl';
import { useItemTermParams } from '@/hooks/useItemTermParams';
import { ImportResultList } from '@/components/shared/ImportResultList';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import type { ImportResult } from './menu-import-pdf.types';

interface MenuImportPDFDoneStepProps {
  importResult: ImportResult;
  onCancel: () => void;
}

export function MenuImportPDFDoneStep({ importResult, onCancel }: MenuImportPDFDoneStepProps) {
  const t = useTranslations('menus');
  const itemTerms = useItemTermParams();

  return (
    <>
      <ImportResultList
        rows={[
          {
            show: importResult.categoriesCreated > 0,
            tone: 'success',
            label: t('categoriesCreated', { count: importResult.categoriesCreated }),
          },
          {
            show: importResult.itemsCreated > 0,
            tone: 'success',
            label: t('itemsCreated', { count: importResult.itemsCreated, ...itemTerms }),
          },
          {
            show: importResult.itemsUpdated > 0,
            tone: 'success',
            label: t('itemsUpdated', { count: importResult.itemsUpdated, ...itemTerms }),
          },
          {
            show: importResult.itemsSkipped > 0,
            tone: 'warning',
            label: t('itemsSkipped', { count: importResult.itemsSkipped, ...itemTerms }),
          },
          {
            show: importResult.errors.length > 0,
            tone: 'error',
            label: t('errorsFound', { count: importResult.errors.length }),
            details: importResult.errors.map((err) => err.message),
          },
        ]}
      />

      {/* Close button */}
      <DialogFooter>
        <Button variant="default" onClick={onCancel}>
          {t('cancel')}
        </Button>
      </DialogFooter>
    </>
  );
}
