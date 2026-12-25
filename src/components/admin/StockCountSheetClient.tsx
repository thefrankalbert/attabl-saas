'use client';

import { useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations, useLocale, useTimeZone } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import { Alert02Icon, ArrowLeft02Icon, Calendar03Icon } from '@hugeicons/core-free-icons';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Progress, ProgressLabel } from '@/components/shared/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { CELL_CLS, HEAD_CLS } from '@/components/admin/dashboard/orders-table.constants';
import { progressPercent } from '@/lib/inventory/progress';
import { useToast } from '@/components/ui/use-toast';

import { cn } from '@/lib/utils';
import { formatQuantity, roundQuantity } from '@/lib/inventory/quantity-format';
import { usePermissions } from '@/hooks/usePermissions';
import { useStockCount } from '@/hooks/queries/useStockCounts';
import {
  actionSaveStockCountLines,
  actionCommitStockCount,
  actionCancelStockCount,
} from '@/app/actions/stock-count';
import type { StockCountStatus } from '@/types/inventory.types';

interface StockCountSheetClientProps {
  tenantId: string;
  countId: string;
}

function StatusBadge({ status }: { status: StockCountStatus }) {
  const t = useTranslations('inventory');
  const map: Record<
    StockCountStatus,
    { label: string; variant: 'default' | 'secondary' | 'destructive' }
  > = {
    open: { label: t('countStatusOpen'), variant: 'default' },
    committed: { label: t('countStatusCommitted'), variant: 'secondary' },
    cancelled: { label: t('countStatusCancelled'), variant: 'destructive' },
  };
  const { label, variant } = map[status];
  return <Badge variant={variant}>{label}</Badge>;
}

export default function StockCountSheetClient({ tenantId, countId }: StockCountSheetClientProps) {
  const locale = useLocale();
  const timeZone = useTimeZone();
  const t = useTranslations('inventory');
  const tc = useTranslations('common');
  const router = useRouter();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // isPending, not isLoading (audit C-018): see StockCountClient.
  const { data, isPending: isLoading } = useStockCount(tenantId, countId);

  // Local edits: ingredient_id -> counted_qty (null = not yet counted)
  const [edits, setEdits] = useState<Map<string, number | null>>(new Map());
  const [isSaving, setIsSaving] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [showCommitDialog, setShowCommitDialog] = useState(false);
  const [showCancelDialog, setShowCancelDialog] = useState(false);

  // Lecture seule aussi sans `inventory.edit` (le chef par defaut): le serveur
  // refuserait l'enregistrement et la validation du comptage.
  const canEdit = usePermissions().can('inventory.edit');
  const isReadOnly = data?.count.status !== 'open' || !canEdit;

  const getDisplayQty = useCallback(
    (ingredientId: string): number | null => {
      if (edits.has(ingredientId)) return edits.get(ingredientId) ?? null;
      const line = data?.lines.find((l) => l.ingredient_id === ingredientId);
      return line?.counted_qty ?? null;
    },
    [edits, data?.lines],
  );

  const getVariance = (ingredientId: string, theoretical: number): number | null => {
    const counted = getDisplayQty(ingredientId);
    if (counted === null) return null;
    // Arrondi: 12 - 13.225 donnait -1.2249999999999996 a l'ecran.
    return roundQuantity(counted - theoretical);
  };

  const linesWithVariance =
    data?.lines.filter((l) => {
      const v = getVariance(l.ingredient_id, l.theoretical_qty);
      return v !== null && v !== 0;
    }).length ?? 0;

  // Nombre de lignes avec une quantite saisie (comptee ou en cours de saisie).
  const countedLinesCount =
    data?.lines.filter((l) => getDisplayQty(l.ingredient_id) !== null).length ?? 0;

  function handleCommitClick() {
    // Valider un comptage vide ne change rien au stock mais ferme l'inventaire.
    if (countedLinesCount === 0) {
      toast({ title: t('countNothingEntered'), variant: 'destructive' });
      return;
    }
    setShowCommitDialog(true);
  }

  async function invalidateAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['stock-count', tenantId, countId] }),
      queryClient.invalidateQueries({ queryKey: ['stock-counts', tenantId] }),
      queryClient.invalidateQueries({ queryKey: ['stock-status', tenantId] }),
      queryClient.invalidateQueries({ queryKey: ['ingredients', tenantId] }),
    ]);
  }

  async function handleSave() {
    if (!data) return;
    setIsSaving(true);

    const lines = data.lines.map((l) => ({
      ingredient_id: l.ingredient_id,
      counted_qty: getDisplayQty(l.ingredient_id),
    }));

    const result = await actionSaveStockCountLines(tenantId, countId, lines);
    setIsSaving(false);

    if (!result.success) {
      toast({ title: result.error, variant: 'destructive' });
      return;
    }

    await invalidateAll();
    setEdits(new Map());
    toast({ title: t('countSaved') });
  }

  async function handleCommit() {
    setIsCommitting(true);
    const saveLines = data?.lines.map((l) => ({
      ingredient_id: l.ingredient_id,
      counted_qty: getDisplayQty(l.ingredient_id),
    }));

    if (saveLines) {
      const saveResult = await actionSaveStockCountLines(tenantId, countId, saveLines);
      if (!saveResult.success) {
        toast({ title: saveResult.error, variant: 'destructive' });
        setIsCommitting(false);
        setShowCommitDialog(false);
        return;
      }
    }

    const result = await actionCommitStockCount(tenantId, countId);
    setIsCommitting(false);
    setShowCommitDialog(false);

    if (!result.success) {
      toast({ title: result.error, variant: 'destructive' });
      return;
    }

    await invalidateAll();
    toast({ title: t('countCommitted') });
  }

  async function handleCancel() {
    setIsCancelling(true);
    const result = await actionCancelStockCount(tenantId, countId);
    setIsCancelling(false);

    if (!result.success) {
      toast({ title: result.error, variant: 'destructive' });
      return;
    }

    await invalidateAll();
    toast({ title: t('countCancelled') });
  }

  if (isLoading) {
    return (
      <div className="flex flex-col flex-1 min-h-0 p-4 sm:p-6 gap-4">
        <Skeleton className="h-8 w-48" />
        <div className="flex-1 space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex flex-col flex-1 min-h-0 p-4 sm:p-6 justify-center">
        <AdminEmptyState icon={Alert02Icon} title={t('countNotFound')} />
      </div>
    );
  }

  const { count, lines } = data;
  // Avancement du comptage sur les lignes chargees (saisies en cours comprises).
  const percent = progressPercent(countedLinesCount, lines.length);

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Header */}
      <div className="shrink-0 flex flex-wrap items-center gap-3 p-4 sm:p-6 border-b border-app-border">
        <Button
          variant="ghost"
          size="sm"
          className="min-h-[44px] min-w-[44px]"
          onClick={() => router.back()}
          aria-label={tc('back')}
        >
          <HugeiconsIcon icon={ArrowLeft02Icon} size={16} strokeWidth={1.5} />
        </Button>
        <div className="flex-1 min-w-0">
          <h1 className="text-base font-semibold truncate">{count.reference ?? t('countSheet')}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <StatusBadge status={count.status} />
            <Badge variant="outline" className="gap-1.5 font-normal text-app-text-muted">
              <HugeiconsIcon icon={Calendar03Icon} size={14} strokeWidth={1.5} />
              {new Date(count.created_at).toLocaleDateString(locale, { timeZone })}
            </Badge>
          </div>
          {percent !== null && (
            <Progress
              value={percent}
              className="mt-2 max-w-sm gap-1 [&_[data-slot=progress-track]]:h-1.5"
            >
              <ProgressLabel className="text-xs font-normal text-app-text-secondary tabular-nums">
                {t('countProgressLabel', {
                  counted: countedLinesCount,
                  total: lines.length,
                  percent,
                })}
              </ProgressLabel>
            </Progress>
          )}
        </div>
        {!isReadOnly && (
          <Button
            variant="outline"
            size="sm"
            className="min-h-[44px] text-destructive max-sm:w-full"
            onClick={() => setShowCancelDialog(true)}
            disabled={isCancelling}
          >
            {t('cancelCount')}
          </Button>
        )}
      </div>

      {/* Table */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className={cn(HEAD_CLS, 'w-[40%]')}>{t('ingredients')}</TableHead>
              <TableHead className={cn(HEAD_CLS, 'text-right')}>{t('theoreticalQty')}</TableHead>
              <TableHead className={cn(HEAD_CLS, 'text-right')}>{t('countedQty')}</TableHead>
              <TableHead className={cn(HEAD_CLS, 'text-right')}>{t('variance')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line) => {
              const variance = getVariance(line.ingredient_id, line.theoretical_qty);

              return (
                <TableRow key={line.id}>
                  <TableCell className={cn(CELL_CLS, 'whitespace-normal')}>
                    <div className="font-medium text-sm">{line.ingredient?.name ?? '-'}</div>
                    <div className="text-xs text-app-text-muted">{line.ingredient?.unit ?? ''}</div>
                  </TableCell>
                  <TableCell className={cn(CELL_CLS, 'text-right tabular-nums')}>
                    {formatQuantity(line.theoretical_qty, locale)}
                  </TableCell>
                  <TableCell className={cn(CELL_CLS, 'text-right')}>
                    {isReadOnly ? (
                      <span className="tabular-nums">
                        {line.counted_qty === null ? '-' : formatQuantity(line.counted_qty, locale)}
                      </span>
                    ) : (
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step="any"
                        className="w-24 text-right min-h-[44px] ml-auto"
                        placeholder="-"
                        value={
                          edits.has(line.ingredient_id)
                            ? (edits.get(line.ingredient_id) ?? '')
                            : (line.counted_qty ?? '')
                        }
                        onChange={(e) => {
                          const raw = e.target.value;
                          setEdits((prev) => {
                            const next = new Map(prev);
                            next.set(line.ingredient_id, raw === '' ? null : parseFloat(raw));
                            return next;
                          });
                        }}
                      />
                    )}
                  </TableCell>
                  <TableCell
                    className={cn(CELL_CLS, 'text-right tabular-nums', {
                      'text-status-error': variance !== null && variance < 0,
                      'text-status-warning': variance !== null && variance > 0,
                      'text-app-text-muted': variance === null || variance === 0,
                    })}
                  >
                    {variance === null
                      ? '-'
                      : variance > 0
                        ? `+${formatQuantity(variance, locale)}`
                        : formatQuantity(variance, locale)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {/* Sticky bottom bar (only when open) */}
      {!isReadOnly && (
        <div className="shrink-0 h-14 border-t border-app-border bg-app-background flex items-center justify-end gap-2 px-4 sm:px-6">
          <Button
            variant="outline"
            size="sm"
            className="min-h-[44px]"
            onClick={() => void handleSave()}
            disabled={isSaving || isCommitting}
          >
            {isSaving ? t('saving') : t('saveCount')}
          </Button>
          <Button
            size="sm"
            className="min-h-[44px]"
            onClick={handleCommitClick}
            disabled={isSaving || isCommitting}
          >
            {t('commitCount')}
          </Button>
        </div>
      )}

      {/* Cancel confirmation: annuler perd les quantites saisies et ne se rouvre pas */}
      <AlertDialog open={showCancelDialog} onOpenChange={setShowCancelDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('cancelCountConfirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('cancelCountConfirmBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancelCountKeep')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleCancel()}>
              {t('cancelCount')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Commit confirmation dialog */}
      <Dialog open={showCommitDialog} onOpenChange={setShowCommitDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('commitConfirmTitle')}</DialogTitle>
            <DialogDescription>
              {linesWithVariance > 0
                ? t('itemsWithVariance', { count: linesWithVariance })
                : t('noVariance')}
              {'. '}
              {t('commitConfirmBody')}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              onClick={() => setShowCommitDialog(false)}
              disabled={isCommitting}
            >
              {tc('cancel')}
            </Button>
            <Button
              onClick={() => void handleCommit()}
              disabled={isCommitting}
              className="min-h-[44px]"
            >
              {isCommitting ? t('saving') : t('commitCount')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
