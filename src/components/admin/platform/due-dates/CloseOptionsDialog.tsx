'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import type { DueDate } from '@/lib/billing/due-dates';
import { cn } from '@/lib/utils';
import { FENETRE } from '../espace/morceaux';
import { useFocusReturn } from '../use-focus-return';

/** Les deux gestes graves, loin de la liste : chacun ouvre sa confirmation habituelle. */
export function CloseOptionsDialog({
  due,
  canSuspend,
  onClose,
  onSuspend,
  onDelete,
}: {
  due: DueDate | null;
  /** Faux pour un restaurant deja ferme (gel ou suspension). */
  canSuspend: boolean;
  onClose: () => void;
  onSuspend: () => void;
  onDelete: () => void;
}) {
  const t = useTranslations('admin.platform.dueDates.close');
  const focusReturn = useFocusReturn();
  const tp = useTranslations('admin.platform');
  return (
    <Dialog open={due !== null} onOpenChange={(open) => !open && onClose()}>
      {due && (
        <DialogContent {...focusReturn} className={cn(FENETRE, 'sm:max-w-md')}>
          <DialogHeader>
            <DialogTitle>{t(canSuspend ? 'title' : 'deleteTitle', { name: due.name })}</DialogTitle>
            <DialogDescription>{t('desc')}</DialogDescription>
          </DialogHeader>
          {canSuspend && (
            <>
              <div className="space-y-3">
                <p className="text-sm text-app-text-secondary">{t('suspendHelp')}</p>
                <Button
                  variant="outline"
                  className="h-11 w-full border-status-error/40 text-status-error hover:text-status-error"
                  onClick={onSuspend}
                >
                  {tp('actionSuspend')}
                </Button>
              </div>
              <Separator />
            </>
          )}
          <div className="space-y-3">
            <p className="text-sm text-app-text-secondary">{t('deleteHelp')}</p>
            <Button
              variant="ghost"
              className="h-11 w-full text-status-error hover:text-status-error"
              onClick={onDelete}
            >
              {tp('actionDelete')}
            </Button>
          </div>
          <DialogFooter>
            <Button variant="outline" className="h-11 text-app-text" onClick={onClose}>
              {tp('cancel')}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
