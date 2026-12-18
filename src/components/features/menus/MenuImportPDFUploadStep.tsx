'use client';

import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon, SparklesIcon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { FieldDescription, FieldGroup } from '@/components/ui/field';
import { Row } from '@/components/shared/FieldRow';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { FileDropItem } from '@/components/shared/FileDropItem';
import type { Menu } from '@/types/admin.types';
import { formatFileSize, type Step } from './menu-import-pdf.types';

interface MenuImportPDFUploadStepProps {
  menus: Menu[];
  menuId: string;
  setMenuId: (value: string) => void;
  step: Step;
  file: File | null;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  handleFileSelect: (selectedFile: File | undefined) => void;
  handleExtract: () => void;
  onCancel: () => void;
}

export function MenuImportPDFUploadStep({
  menus,
  menuId,
  setMenuId,
  step,
  file,
  fileInputRef,
  handleFileSelect,
  handleExtract,
  onCancel,
}: MenuImportPDFUploadStepProps) {
  const t = useTranslations('menus');

  return (
    <>
      {/* Target menu selector */}
      <FieldGroup>
        <Row label={t('targetMenu')} htmlFor="pdf-import-menu">
          <Select
            value={menuId || undefined}
            onValueChange={setMenuId}
            disabled={step === 'extracting'}
          >
            <SelectTrigger id="pdf-import-menu" className="w-full">
              <SelectValue placeholder={t('selectTargetMenu')} />
            </SelectTrigger>
            <SelectContent>
              {menus.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
      </FieldGroup>

      <FileDropItem
        accept=".pdf"
        inputRef={fileInputRef}
        onFile={handleFileSelect}
        busy={step === 'extracting'}
        title={step === 'extracting' ? t('pdfImporting') : file ? file.name : t('pdfDragAndDrop')}
        description={
          step === 'extracting'
            ? (file?.name ?? '')
            : file
              ? formatFileSize(file.size)
              : t('pdfMaxFileSize')
        }
      />

      <FieldDescription>{t('pdfAiNotice')}</FieldDescription>

      {/* Action buttons */}
      <DialogFooter className="gap-2 sm:gap-0">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={step === 'extracting'}>
          {t('cancel')}
        </Button>
        <Button
          variant="default"
          disabled={!file || !menuId || step === 'extracting'}
          onClick={handleExtract}
        >
          {step === 'extracting' ? (
            <HugeiconsIcon
              size={16}
              icon={Loading03Icon}
              strokeWidth={1.5}
              className="animate-spin"
            />
          ) : (
            <HugeiconsIcon size={16} icon={SparklesIcon} strokeWidth={1.5} />
          )}
          {step === 'extracting' ? t('pdfImporting') : t('importPdf')}
        </Button>
      </DialogFooter>
    </>
  );
}
