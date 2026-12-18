'use client';

import { useState, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { useItemTermParams } from '@/hooks/useItemTermParams';
import { HugeiconsIcon } from '@hugeicons/react';
import { Download01Icon, Loading03Icon } from '@hugeicons/core-free-icons';
import { useToast } from '@/components/ui/use-toast';
import { useImportPost } from '@/hooks/useImportPost';
import { FileDropItem } from '@/components/shared/FileDropItem';
import { ImportResultList } from '@/components/shared/ImportResultList';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { FieldGroup } from '@/components/ui/field';
import { Row } from '@/components/shared/FieldRow';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { Menu } from '@/types/admin.types';

// --- Types ----------------------------------------------

interface ImportResult {
  categoriesCreated: number;
  itemsCreated: number;
  itemsUpdated: number;
  itemsSkipped: number;
  errors: Array<{ row: number; message: string }>;
}

interface MenuImportExcelProps {
  menus: Menu[];
  onImportComplete: () => void;
  onCancel: () => void;
}

// --- Helpers --------------------------------------------

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// --- Component ------------------------------------------

export default function MenuImportExcel({
  menus,
  onImportComplete,
  onCancel,
}: MenuImportExcelProps) {
  const t = useTranslations('menus');
  const itemTerms = useItemTermParams();
  const { toast } = useToast();
  const postImport = useImportPost();

  const [importMenuId, setImportMenuId] = useState<string>(menus.length === 1 ? menus[0].id : '');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_FILE_SIZE) {
      toast({ title: t('maxFileSize'), variant: 'destructive' });
      return;
    }
    // .xlsx uniquement: l'ancien format .xls n'est pas lisible par le serveur.
    if (!/\.xlsx$/i.test(file.name)) {
      toast({ title: t('invalidFormat'), variant: 'destructive' });
      return;
    }
    setImportFile(file);
    setImportResult(null);
  };

  const handleImport = async () => {
    if (!importFile) return;
    setImporting(true);
    setImportResult(null);

    try {
      const formData = new FormData();
      formData.append('file', importFile);
      formData.append('menuId', importMenuId);

      const response = await postImport('/api/menu-import', formData, t('importError'));
      if (!response.ok) {
        // Le detail par ligne n'existe que pour un refus du serveur.
        if (response.errors.length > 0) {
          setImportResult({
            categoriesCreated: 0,
            itemsCreated: 0,
            itemsUpdated: 0,
            itemsSkipped: 0,
            errors: response.errors,
          });
        }
        return;
      }
      // Reponse du serveur de cette application, champs completes un a un ci-dessous.
      const data = response.data as Partial<ImportResult>;

      const result: ImportResult = {
        categoriesCreated: data.categoriesCreated ?? 0,
        itemsCreated: data.itemsCreated ?? 0,
        itemsUpdated: data.itemsUpdated ?? 0,
        itemsSkipped: data.itemsSkipped ?? 0,
        errors: data.errors ?? [],
      };
      setImportResult(result);

      // Un "succes" n'est annonce que si au moins un plat a ete cree ou mis a jour.
      if (result.itemsCreated + result.itemsUpdated === 0) {
        toast({ title: t('importNothing'), variant: 'destructive' });
        return;
      }
      toast({ title: result.itemsSkipped > 0 ? t('importPartial') : t('importSuccess') });
      onImportComplete();
    } catch {
      toast({ title: t('importError'), variant: 'destructive' });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Download template link */}
      <Button asChild variant="link" className="h-auto p-0">
        <a href="/api/menu-import" download>
          <HugeiconsIcon icon={Download01Icon} size={16} strokeWidth={1.5} />
          {t('downloadTemplate')}
        </a>
      </Button>

      {/* Target menu selector */}
      <FieldGroup>
        <Row label={t('targetMenu')} htmlFor="import-menu">
          <Select value={importMenuId || undefined} onValueChange={setImportMenuId}>
            <SelectTrigger id="import-menu" className="w-full">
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
        accept=".xlsx"
        inputRef={fileInputRef}
        onFile={handleFileSelect}
        title={importFile ? importFile.name : t('dragAndDrop')}
        description={importFile ? formatFileSize(importFile.size) : t('maxFileSize')}
      />

      {/* Import results */}
      {importResult && (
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
              details: importResult.errors.map((err) =>
                t('rowError', { row: err.row, message: err.message }),
              ),
            },
          ]}
        />
      )}

      {/* Action buttons */}
      <DialogFooter className="gap-2 sm:gap-0">
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t('cancel')}
        </Button>
        <Button
          variant="default"
          disabled={importing || !importFile || !importMenuId}
          onClick={handleImport}
        >
          {importing && (
            <HugeiconsIcon
              size={16}
              icon={Loading03Icon}
              strokeWidth={1.5}
              className="animate-spin"
            />
          )}
          {importing ? t('importing') : t('importExcel')}
        </Button>
      </DialogFooter>
    </div>
  );
}
