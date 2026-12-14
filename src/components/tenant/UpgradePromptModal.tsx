'use client';

import { useTranslations } from 'next-intl';
import Link from 'next/link';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { GatedFeature } from '@/contexts/SubscriptionContext';

interface UpgradePromptModalProps {
  feature: GatedFeature;
  checkoutUrl: string;
  onClose: () => void;
}

export function UpgradePromptModal({ feature, checkoutUrl, onClose }: UpgradePromptModalProps) {
  const t = useTranslations('admin.upgradeWall');
  const tc = useTranslations('common');

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <Badge variant="secondary" className="w-fit self-center sm:self-start">
            {t('planRequired')}
          </Badge>
          <DialogTitle>{t(`${feature}.title`)}</DialogTitle>
          <DialogDescription>{t(`${feature}.desc`)}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button variant="ghost" onClick={onClose}>
            {tc('later')}
          </Button>
          <Button asChild>
            <Link href={checkoutUrl} onClick={onClose}>
              {t('upgradeCta')}
            </Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
