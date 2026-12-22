'use client';

import { useState, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { useItemTermParams } from '@/hooks/useItemTermParams';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  AlertCircleIcon,
  CheckmarkCircle02Icon,
  Download01Icon,
  Loading03Icon,
  Upload01Icon,
} from '@hugeicons/core-free-icons';
import { useToast } from '@/components/ui/use-toast';
import { useImportPost } from '@/hooks/useImportPost';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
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
  const [isDragOver, setIsDragOver] = useState(false);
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

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files[0];
    handleFileSelect(file);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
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
      const complet = result.itemsSkipped === 0 && result.errors.length === 0;
      toast({ title: complet ? t('importSuccess') : t('importPartial') });
      // Le fichier est parti : il ne doit pas pouvoir repartir une seconde
      // fois (doublons). Import sans souci : la fenetre se ferme ; sinon elle
      // reste ouverte pour lire les lignes ecartees (defaut 19 du 18/12).
      setImportFile(null);
      onImportComplete();
      if (complet) onCancel();
    } catch {
      toast({ title: t('importError'), variant: 'destructive' });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Download template link */}
      <a
        href="/api/menu-import"
        download
        className="inline-flex items-center gap-2 text-sm font-medium text-accent hover:text-accent/80 transition-colors"
      >
        <HugeiconsIcon size={16} icon={Download01Icon} strokeWidth={1.5} />
        {t('downloadTemplate')}
      </a>

      {/* Target menu selector */}
      <div className="space-y-1.5">
        <Label htmlFor="import-menu" className="text-app-text">
          {t('targetMenu')}
        </Label>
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
      </div>

      {/* File upload drop zone */}
      <div
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onClick={() => fileInputRef.current?.click()}
        className={cn(
          'relative flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-8 cursor-pointer transition-all',
          isDragOver
            ? 'border-app-border bg-app-hover'
            : 'border-app-border bg-app-elevated hover:border-app-border hover:bg-app-hover',
        )}
      >
        {/* eslint-disable-next-line react/forbid-elements -- <input type="file"> is the CLAUDE.md-documented exception (no shadcn equivalent) */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx"
          className="hidden"
          onChange={(e) => handleFileSelect(e.target.files?.[0])}
        />
        <div className="w-12 h-12 bg-app-card rounded-xl border border-app-border flex items-center justify-center">
          <HugeiconsIcon
            size={20}
            icon={Upload01Icon}
            strokeWidth={1.5}
            className="text-app-text-muted"
          />
        </div>
        {importFile ? (
          <div className="text-center">
            <p className="text-sm font-semibold text-app-text">{importFile.name}</p>
            <p className="text-xs text-app-text-secondary mt-0.5">
              {formatFileSize(importFile.size)}
            </p>
          </div>
        ) : (
          <div className="text-center">
            <p className="text-sm text-app-text-secondary">{t('dragAndDrop')}</p>
            <p className="text-xs text-app-text-muted mt-1">{t('maxFileSize')}</p>
          </div>
        )}
      </div>

      {/* Import results */}
      {importResult && (
        <div className="rounded-xl border border-app-border bg-app-elevated p-4 space-y-2">
          {importResult.categoriesCreated > 0 && (
            <div className="flex items-center gap-2 text-sm text-status-success">
              <HugeiconsIcon
                size={16}
                icon={CheckmarkCircle02Icon}
                strokeWidth={1.5}
                className="flex-shrink-0"
              />
              {t('categoriesCreated', { count: importResult.categoriesCreated })}
            </div>
          )}
          {importResult.itemsCreated > 0 && (
            <div className="flex items-center gap-2 text-sm text-status-success">
              <HugeiconsIcon
                size={16}
                icon={CheckmarkCircle02Icon}
                strokeWidth={1.5}
                className="flex-shrink-0"
              />
              {t('itemsCreated', { count: importResult.itemsCreated, ...itemTerms })}
            </div>
          )}
          {importResult.itemsUpdated > 0 && (
            <div className="flex items-center gap-2 text-sm text-status-success">
              <HugeiconsIcon
                size={16}
                icon={CheckmarkCircle02Icon}
                strokeWidth={1.5}
                className="flex-shrink-0"
              />
              {t('itemsUpdated', { count: importResult.itemsUpdated, ...itemTerms })}
            </div>
          )}
          {importResult.itemsSkipped > 0 && (
            <div className="flex items-center gap-2 text-sm text-status-warning">
              <HugeiconsIcon
                size={16}
                icon={AlertCircleIcon}
                strokeWidth={1.5}
                className="flex-shrink-0"
              />
              {t('itemsSkipped', { count: importResult.itemsSkipped, ...itemTerms })}
            </div>
          )}
          {importResult.errors.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-medium text-status-error">
                <HugeiconsIcon
                  size={16}
                  icon={AlertCircleIcon}
                  strokeWidth={1.5}
                  className="flex-shrink-0"
                />
                {t('errorsFound', { count: importResult.errors.length })}
              </div>
              <ul className="ml-6 space-y-0.5">
                {importResult.errors.map((err, i) => (
                  <li key={i} className="text-xs text-status-error">
                    {t('rowError', { row: err.row, message: err.message })}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Action buttons */}
      <div className="flex justify-end gap-3 pt-4 border-t border-app-border">
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t('cancel')}
        </Button>
        <Button
          variant="default"
          disabled={importing || (!!importFile && !importMenuId)}
          onClick={importFile ? handleImport : () => fileInputRef.current?.click()}
          className="gap-2 rounded-xl"
        >
          {importing && (
            <HugeiconsIcon
              size={16}
              icon={Loading03Icon}
              strokeWidth={1.5}
              className="animate-spin"
            />
          )}
          {importing ? t('importing') : importFile ? t('importExcel') : t('chooseFile')}
        </Button>
      </div>
    </div>
  );
}
