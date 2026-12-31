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
import { useFocusReturn } from '../use-focus-return';

// La croix du composant partage fait 16 px : agrandie a 44 px d'ici, sans le modifier.
export const WINDOW =
  'max-sm:pb-[calc(env(safe-area-inset-bottom)+1.5rem)] sm:max-w-md [&>button]:top-1 [&>button]:right-1 [&>button]:flex [&>button]:size-11 [&>button]:items-center [&>button]:justify-center';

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
        <DialogContent {...focusReturn} className={WINDOW}>
          <DialogHeader>
            <DialogTitle className="px-8 leading-snug sm:pl-0">
              {t(canSuspend ? 'title' : 'deleteTitle', { name: due.name })}
            </DialogTitle>
            <DialogDescription>{t('desc')}</DialogDescription>
          </DialogHeader>
          {canSuspend && (
            <>
              <div className="space-y-3">
                <p className="text-sm text-app-text-secondary">{t('suspendHelp')}</p>
                <Button variant="outline" className="h-11 w-full text-app-text" onClick={onSuspend}>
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
