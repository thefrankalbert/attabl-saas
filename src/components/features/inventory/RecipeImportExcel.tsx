'use client';

import { useState, useRef } from 'react';
import { useTranslations } from 'next-intl';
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
import { cn } from '@/lib/utils';
import { IconTile } from '@/components/admin/dashboard/IconTile';

// --- Types ----------------------------------------------

interface RecipeImportResult {
  recipesCreated: number;
  recipesUpdated: number;
  recipesRemoved: number;
  recipesUnchanged: number;
  ingredientsCreated: number;
  ingredientsCreatedNames: string[];
  itemsSkipped: number;
  errors: Array<{ row: number; message: string }>;
}

interface RecipeImportExcelProps {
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

export default function RecipeImportExcel({ onImportComplete, onCancel }: RecipeImportExcelProps) {
  const t = useTranslations('inventoryImport');
  const { toast } = useToast();
  const postImport = useImportPost();

  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<RecipeImportResult | null>(null);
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

      const response = await postImport('/api/recipe-import', formData, t('importError'));
      if (!response.ok) {
        // Le detail par ligne n'existe que pour un refus du serveur.
        if (response.errors.length > 0) {
          setImportResult({
            recipesCreated: 0,
            recipesUpdated: 0,
            recipesRemoved: 0,
            recipesUnchanged: 0,
            ingredientsCreated: 0,
            ingredientsCreatedNames: [],
            itemsSkipped: 0,
            errors: response.errors,
          });
        }
        return;
      }
      // Reponse du serveur de cette application, champs completes un a un ci-dessous.
      const data = response.data as Partial<RecipeImportResult>;

      const result: RecipeImportResult = {
        recipesCreated: data.recipesCreated ?? 0,
        recipesUpdated: data.recipesUpdated ?? 0,
        recipesRemoved: data.recipesRemoved ?? 0,
        recipesUnchanged: data.recipesUnchanged ?? 0,
        ingredientsCreated: data.ingredientsCreated ?? 0,
        ingredientsCreatedNames: Array.isArray(data.ingredientsCreatedNames)
          ? data.ingredientsCreatedNames
          : [],
        itemsSkipped: data.itemsSkipped ?? 0,
        errors: data.errors ?? [],
      };
      setImportResult(result);

      // Pas de "succes" annonce si aucune ligne n'a ete creee, modifiee ni retiree.
      if (result.recipesCreated + result.recipesUpdated + result.recipesRemoved === 0) {
        // Fichier recharge sans modification: rien a ecrire, ce n'est pas un echec.
        if (result.errors.length === 0 && result.recipesUnchanged > 0) {
          toast({ title: t('importUpToDate') });
          return;
        }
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
      <a
        href="/api/recipe-import"
        download
        className="inline-flex items-center gap-2 text-sm font-medium text-accent hover:text-accent/80 transition-colors"
      >
        <HugeiconsIcon icon={Download01Icon} size={16} strokeWidth={1.5} />
        {t('downloadRecipes')}
      </a>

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
        <IconTile icon={Upload01Icon} />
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
          {importResult.recipesCreated > 0 && (
            <div className="flex items-center gap-2 text-sm text-status-success">
              <HugeiconsIcon
                icon={CheckmarkCircle02Icon}
                size={16}
                strokeWidth={1.5}
                className="flex-shrink-0"
              />
              {t('recipesCreated', { count: importResult.recipesCreated })}
            </div>
          )}
          {importResult.recipesUpdated > 0 && (
            <div className="flex items-center gap-2 text-sm text-status-success">
              <HugeiconsIcon
                icon={CheckmarkCircle02Icon}
                size={16}
                strokeWidth={1.5}
                className="flex-shrink-0"
              />
              {t('recipesUpdated', { count: importResult.recipesUpdated })}
            </div>
          )}
          {importResult.recipesRemoved > 0 && (
            <div className="flex items-center gap-2 text-sm text-status-success">
              <HugeiconsIcon
                icon={CheckmarkCircle02Icon}
                size={16}
                strokeWidth={1.5}
                className="flex-shrink-0"
              />
              {t('recipesRemoved', { count: importResult.recipesRemoved })}
            </div>
          )}
          {importResult.recipesUnchanged > 0 && (
            <div className="flex items-center gap-2 text-sm text-app-text-secondary">
              <HugeiconsIcon
                icon={CheckmarkCircle02Icon}
                size={16}
                strokeWidth={1.5}
                className="flex-shrink-0"
              />
              {t('recipesUnchanged', { count: importResult.recipesUnchanged })}
            </div>
          )}
          {importResult.ingredientsCreated > 0 && (
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm text-status-info">
                <HugeiconsIcon
                  icon={CheckmarkCircle02Icon}
                  size={16}
                  strokeWidth={1.5}
                  className="flex-shrink-0"
                />
                {t('ingredientsCreated', { count: importResult.ingredientsCreated })}
              </div>
              {importResult.ingredientsCreatedNames.length > 0 && (
                <p className="pl-6 text-xs text-app-text-secondary">
                  {t('ingredientsCreatedNames', {
                    names: importResult.ingredientsCreatedNames.join(', '),
                  })}
                </p>
              )}
            </div>
          )}
          {importResult.itemsSkipped > 0 && (
            <div className="flex items-center gap-2 text-sm text-status-warning">
              <HugeiconsIcon
                icon={AlertCircleIcon}
                size={16}
                strokeWidth={1.5}
                className="flex-shrink-0"
              />
              {t('itemsSkipped', { count: importResult.itemsSkipped })}
            </div>
          )}
          {importResult.errors.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-medium text-status-error">
                <HugeiconsIcon
                  icon={AlertCircleIcon}
                  size={16}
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
          disabled={importing}
          onClick={importFile ? handleImport : () => fileInputRef.current?.click()}
          className="gap-2 rounded-xl"
        >
          {importing && (
            <HugeiconsIcon
              icon={Loading03Icon}
              size={16}
              strokeWidth={1.5}
              className="animate-spin motion-reduce:animate-none"
            />
          )}
          {importing ? t('importing') : importFile ? t('importExcel') : t('chooseFile')}
        </Button>
      </div>
    </div>
  );
}
