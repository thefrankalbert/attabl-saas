'use client';

import { useState, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Download01Icon, Loading03Icon } from '@hugeicons/core-free-icons';
import { useToast } from '@/components/ui/use-toast';
import { useImportPost } from '@/hooks/useImportPost';
import { FileDropItem } from '@/components/shared/FileDropItem';
import { ImportResultList } from '@/components/shared/ImportResultList';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';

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
      <Button asChild variant="link" className="h-auto p-0">
        <a href="/api/recipe-import" download>
          <HugeiconsIcon icon={Download01Icon} size={16} strokeWidth={1.5} />
          {t('downloadRecipes')}
        </a>
      </Button>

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
              show: importResult.recipesCreated > 0,
              tone: 'success',
              label: t('recipesCreated', { count: importResult.recipesCreated }),
            },
            {
              show: importResult.recipesUpdated > 0,
              tone: 'success',
              label: t('recipesUpdated', { count: importResult.recipesUpdated }),
            },
            {
              show: importResult.recipesRemoved > 0,
              tone: 'success',
              label: t('recipesRemoved', { count: importResult.recipesRemoved }),
            },
            {
              show: importResult.recipesUnchanged > 0,
              tone: 'muted',
              label: t('recipesUnchanged', { count: importResult.recipesUnchanged }),
            },
            {
              show: importResult.ingredientsCreated > 0,
              tone: 'info',
              label: t('ingredientsCreated', { count: importResult.ingredientsCreated }),
              details:
                importResult.ingredientsCreatedNames.length > 0
                  ? [
                      t('ingredientsCreatedNames', {
                        names: importResult.ingredientsCreatedNames.join(', '),
                      }),
                    ]
                  : [],
            },
            {
              show: importResult.itemsSkipped > 0,
              tone: 'warning',
              label: t('itemsSkipped', { count: importResult.itemsSkipped }),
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
        <Button variant="default" disabled={importing || !importFile} onClick={handleImport}>
          {importing && (
            <HugeiconsIcon
              size={16}
              icon={Loading03Icon}
              strokeWidth={1.5}
              className="animate-spin motion-reduce:animate-none"
            />
          )}
          {importing ? t('importing') : t('importExcel')}
        </Button>
      </DialogFooter>
    </div>
  );
}
