'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { CancelCircleIcon, Loading03Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/components/ui/use-toast';
import { actionUpdateOrderStatus } from '@/app/actions/orders';
import { usePermissions } from '@/hooks/usePermissions';
import { useManagerOverride } from '@/components/admin/useManagerOverride';
import { MONEY_PERMISSIONS, actMode } from '@/lib/admin-roles';
import type { Order } from '@/types/admin.types';

interface CancelOrderButtonProps {
  order: Order;
  onCancelled: () => void;
}

/**
 * Annuler une commande depuis sa fiche (troisieme contre-audit du lot A).
 *
 * Sans ce bouton, l'annulation n'existait que dans la liste des commandes
 * recentes du tableau de bord: une commande d'ardoise ancienne et remboursee
 * ne pouvait jamais etre annulee, et l'ardoise jamais soldee.
 *
 * Visible seulement quand les regles de la base l'acceptent (ni payee, ni deja
 * annulee). Lot 3 : "Annuler" en entier annule directement ; au niveau borne
 * (caissier, serveur), le code d'un responsable est demande d'abord. Une
 * commande remboursee ou offerte demande l'autorite sur l'argent, un acompte
 * au registre demande "Rembourser" en entier (rembourser d'abord).
 */
export function CancelOrderButton({ order, onCancelled }: CancelOrderButtonProps) {
  const t = useTranslations('orders');
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const { can, levels } = usePermissions();
  const { askOverride, overrideDialog } = useManagerOverride(order.tenant_id);
  const mode = actMode(levels, 'cancel');
  const canManageMoney = can(MONEY_PERMISSIONS);

  const paymentStatus = order.payment_status ?? 'pending';
  if (mode === 'none' || order.status === 'cancelled' || paymentStatus === 'paid') return null;
  // Remboursee ou offerte: cancelOrder l'accepte, mais la base la refuse a qui
  // n'a pas l'autorite sur l'argent (le caissier lisait "Annulation
  // impossible" apres avoir confirme). Le bouton suit la regle reelle.
  if ((paymentStatus === 'refunded' || paymentStatus === 'comp') && !canManageMoney) return null;
  // Acompte au registre (partial): la base ne laisse annuler qu'a qui detient
  // "Rembourser" en entier (20261204190000); cancelOrder traduit ce refus.
  if (paymentStatus === 'partial' && levels['orders.refund'] !== 'full') return null;

  const handleConfirm = async () => {
    let overrideId: string | undefined;
    if (mode === 'code') {
      setOpen(false);
      const granted = await askOverride({ act: 'cancel', orderId: order.id });
      if (!granted) return;
      overrideId = granted;
    }
    setLoading(true);
    try {
      const result = await actionUpdateOrderStatus(
        order.tenant_id,
        order.id,
        'cancelled',
        overrideId,
      );
      if (result.error) {
        toast({ title: t('cancelOrderFailed'), description: result.error, variant: 'destructive' });
        return;
      }
      toast({ title: t('cancelOrderDone') });
      setOpen(false);
      onCancelled();
    } catch {
      toast({ title: t('cancelOrderFailed'), variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  // Le bouton est le declencheur de la boite (AlertDialogTrigger asChild, un
  // seul element bouton): a la fermeture (Echap, "Garder la commande"), Radix
  // rend le focus au bouton au lieu de BODY (verification visuelle, D4).
  return (
    <>
      <AlertDialog open={open} onOpenChange={(o) => !loading && setOpen(o)}>
        <AlertDialogTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            disabled={loading}
            className="w-full justify-start h-8 text-xs text-[var(--destructive)]"
          >
            <HugeiconsIcon
              icon={CancelCircleIcon}
              strokeWidth={1.5}
              className="w-3.5 h-3.5 mr-1.5"
            />{' '}
            {t('cancelOrderButton')}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('cancelOrderTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('cancelOrderDescription')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={loading}>{t('cancelOrderKeep')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleConfirm();
              }}
              disabled={loading}
              className="bg-[var(--destructive)] text-[var(--destructive-foreground)] hover:bg-[var(--destructive)] hover:opacity-90"
            >
              {loading && (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  strokeWidth={1.5}
                  className="w-3.5 h-3.5 mr-1.5 animate-spin"
                />
              )}
              {t('cancelOrderButton')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {overrideDialog}
    </>
  );
}
