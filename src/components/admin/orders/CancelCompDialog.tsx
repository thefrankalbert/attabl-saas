'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon, Undo02Icon } from '@hugeicons/core-free-icons';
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
import { actionCancelComp } from '@/app/actions/comp-cancel';

interface CancelCompDialogProps {
  tenantId: string;
  orderId: string;
  /** Called after a successful cancellation so the parent can refresh. */
  onCancelled: () => void;
}

/**
 * "Annuler l'offert" (D9, audit 2026-12-03). Shown to the money authority; the
 * database only accepts the owner or manager POSTE, during the service day of
 * the comp, and writes the audit log. Its refusals are shown as they are.
 */
export default function CancelCompDialog({
  tenantId,
  orderId,
  onCancelled,
}: CancelCompDialogProps) {
  const t = useTranslations('payment');
  const tc = useTranslations('common');
  const { toast } = useToast();

  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);

  const handleCancel = async () => {
    if (reason.trim().length < 3) return;
    setLoading(true);
    const res = await actionCancelComp(tenantId, orderId, reason.trim());
    setLoading(false);
    if (!res.success) {
      toast({ title: t('cancelCompError'), description: res.error, variant: 'destructive' });
      return;
    }
    toast({ title: t('cancelCompSuccess') });
    setReason('');
    setOpen(false);
    onCancelled();
  };

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        className="h-9 w-full text-xs"
      >
        <HugeiconsIcon icon={Undo02Icon} strokeWidth={1.5} className="w-3.5 h-3.5 mr-1.5" />
        {t('cancelComp')}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('cancelComp')}</DialogTitle>
            <DialogDescription>{t('cancelCompDescription')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="cancel-comp-reason" className="text-xs">
              {t('cancelCompReason')}
            </Label>
            <Textarea
              id="cancel-comp-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              rows={3}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={loading}>
              {tc('cancel')}
            </Button>
            <Button onClick={handleCancel} disabled={loading || reason.trim().length < 3}>
              {loading ? (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  strokeWidth={1.5}
                  className="w-4 h-4 mr-1.5 animate-spin"
                />
              ) : null}
              {t('cancelCompConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
