'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { GiftIcon, Loading03Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { actionCompOrder } from '@/app/actions/orders';
import { usePermissions } from '@/hooks/usePermissions';
import { useManagerOverride } from '@/components/admin/useManagerOverride';
import { actMode } from '@/lib/admin-roles';

interface CompOrderDialogProps {
  tenantId: string;
  orderId: string;
  /** Called after a successful comp so the parent can refresh. */
  onComped: () => void;
}

/**
 * "Offrir la commande" (comp). Lot 3 (F.5) : une remise de 100 %. "Remise" en
 * entier offre directement ; au niveau borne (caissier, serveur), le code d'un
 * responsable est demande d'abord, et la base consomme l'autorisation dans la
 * transaction de l'offert. Fermer une commande gratuitement est une surface de
 * fraude : le motif est exige et journalise.
 */
export default function CompOrderDialog({ tenantId, orderId, onComped }: CompOrderDialogProps) {
  const t = useTranslations('payment');
  const tc = useTranslations('common');
  const { toast } = useToast();

  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const { levels } = usePermissions();
  const mode = actMode(levels, 'discount');
  const { askOverride, overrideDialog } = useManagerOverride(tenantId);

  const handleComp = async () => {
    if (!reason.trim()) return;
    let overrideId: string | undefined;
    if (mode === 'code') {
      const granted = await askOverride({ act: 'discount', orderId });
      if (!granted) return;
      overrideId = granted;
    }
    setLoading(true);
    const res = await actionCompOrder(tenantId, orderId, reason.trim(), overrideId);
    setLoading(false);
    if (res.error) {
      toast({ title: t('compError'), description: res.error, variant: 'destructive' });
      return;
    }
    toast({ title: t('compSuccess') });
    setReason('');
    setOpen(false);
    onComped();
  };

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        className="h-9 w-full text-xs"
      >
        <HugeiconsIcon icon={GiftIcon} strokeWidth={1.5} className="w-3.5 h-3.5 mr-1.5" />
        {t('compOrder')}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('compOrder')}</DialogTitle>
            <DialogDescription>{t('compReasonPlaceholder')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="comp-reason" className="text-xs">
              {t('compReason')}
            </Label>
            <Textarea
              id="comp-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              rows={3}
              placeholder={t('compReasonPlaceholder')}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={loading}>
              {tc('cancel')}
            </Button>
            <Button onClick={handleComp} disabled={loading || !reason.trim()}>
              {loading ? (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  strokeWidth={1.5}
                  className="w-4 h-4 mr-1.5 animate-spin"
                />
              ) : null}
              {t('compConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {overrideDialog}
    </>
  );
}
