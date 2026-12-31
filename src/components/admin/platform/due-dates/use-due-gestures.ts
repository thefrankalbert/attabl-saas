'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { actionUnsuspendTenant } from '@/app/actions/platform-admin';
import type { DueDate } from '@/lib/billing/due-dates';
import type { PlatformTenantRow } from '@/types/platform-admin.types';
import type { ConfirmActionState } from '../ConfirmActionDialog';
import { tenantConfirms, type RunAction } from '../tenant-confirms';
import { remainingBlock } from './presentation';
import type { DueGesture } from './RowMenu';

/** Chaque geste d'une echeance ouvre une fenetre ou une action deja existante. */
export function useDueGestures({
  tenants,
  run,
  onConfirm,
  onSubscription,
  onKeepOpen,
  onImpersonate,
  onTeam,
  onFile,
  onPayments,
}: {
  tenants: PlatformTenantRow[];
  run: RunAction;
  onConfirm: (state: ConfirmActionState) => void;
  onSubscription: (tn: { id: string; name: string; currency: string | null }) => void;
  onKeepOpen: (
    tn: { id: string; name: string },
    currentEnd: string | null,
    closed: boolean,
  ) => void;
  onImpersonate: (tenantId: string) => void;
  onTeam: (due: DueDate) => void;
  onFile: (due: DueDate) => void;
  onPayments: () => void;
}) {
  const t = useTranslations('admin.platform');
  const td = useTranslations('admin.platform.dueDates');
  /** Le restaurant dont la fenetre "Bloquer ou supprimer" est ouverte. */
  const [closing, setClosing] = useState<DueDate | null>(null);
  const confirms = tenantConfirms(t, run);
  const tenantOf = (id: string) => tenants.find((x) => x.id === id);

  function liftSuspension(due: DueDate) {
    const block = remainingBlock(due);
    const verb = t(block ? 'actionLiftSuspension' : 'actionUnsuspend');
    onConfirm({
      title: td('lift.title', { action: verb, name: due.name }),
      description: block
        ? td('lift.staysClosed', { reason: td(`freezes.${block}`) })
        : td(due.state === 'late' ? 'lift.late' : 'lift.reopens'),
      confirmLabel: verb,
      onConfirm: () => run(() => actionUnsuspendTenant(due.id)),
    });
  }

  function onDueGesture(due: DueDate, gesture: DueGesture) {
    if (gesture === 'renew') return onSubscription(due);
    if (gesture === 'keep_open') {
      return onKeepOpen(due, due.endsAt, due.closed || due.action === 'reopen');
    }
    if (gesture === 'lift_suspension') return liftSuspension(due);
    if (gesture === 'confirm_payment') return onPayments();
    if (gesture === 'view') return onImpersonate(due.id);
    if (gesture === 'close') return setClosing(due);
    if (gesture === 'team') return onTeam(due);
    if (gesture === 'file') return onFile(due);
    const tn = tenantOf(due.id);
    if (tn) onConfirm(gesture === 'suspend' ? confirms.suspend(tn) : confirms.domain(tn));
  }

  /** De la fenetre des deux gestes graves vers la confirmation habituelle. */
  function confirmClosing(kind: 'suspend' | 'remove') {
    const tn = closing && tenantOf(closing.id);
    setClosing(null);
    if (tn) onConfirm(confirms[kind](tn));
  }

  return { onDueGesture, closing, setClosing, confirmClosing };
}
