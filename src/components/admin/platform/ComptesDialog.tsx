'use client';

import { useTranslations } from 'next-intl';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { PlatformTenantRow, PlatformUserRow } from '@/types/platform-admin.types';
import type { ConfirmActionState } from './ConfirmActionDialog';
import { WINDOW } from './due-dates/CloseOptionsDialog';
import { Illisible } from './espace/morceaux';
import type { RunAction } from './tenant-confirms';
import { TenantUsers } from './TenantUsers';
import { useFocusReturn } from './use-focus-return';

/** Les comptes d'un restaurant : bloquer, debloquer, supprimer, restaurer. */
export function ComptesDialog({
  tenant,
  comptes,
  pending,
  onClose,
  run,
  onConfirm,
}: {
  tenant: PlatformTenantRow | null;
  /** `null` : les comptes n'ont pas pu etre lus. */
  comptes: PlatformUserRow[] | null;
  pending: boolean;
  onClose: () => void;
  run: RunAction;
  onConfirm: (state: ConfirmActionState) => void;
}) {
  const focusReturn = useFocusReturn();
  const t = useTranslations('admin.platform.espace');
  return (
    <Dialog open={tenant !== null} onOpenChange={(open) => !open && onClose()}>
      {tenant && (
        <DialogContent
          {...focusReturn}
          className={cn(WINDOW, 'max-h-[85dvh] overflow-y-auto sm:max-w-xl')}
        >
          <DialogHeader>
            <DialogTitle className="px-8 leading-snug sm:pl-0">
              {t('comptes.titre', { nom: tenant.name })}
            </DialogTitle>
            <DialogDescription className="break-words">
              {t('comptes.nombre', {
                nombre: comptes?.length ?? 0,
                adresse: tenant.custom_domain ?? tenant.slug,
              })}
            </DialogDescription>
          </DialogHeader>
          {comptes ? (
            <TenantUsers users={comptes} isPending={pending} run={run} onConfirm={onConfirm} />
          ) : (
            <Illisible quoi={t('illisible.comptes')} />
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}
