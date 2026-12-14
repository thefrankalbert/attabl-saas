'use client';

import { type FormEvent } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { FieldGroup } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import AdminModal from '@/components/admin/AdminModal';
import { Row } from '@/components/shared/FieldRow';

interface AddZoneDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
  zoneName: string;
  onZoneNameChange: (value: string) => void;
  zonePrefix: string;
  onZonePrefixChange: (value: string) => void;
  saving: boolean;
}

export function AddZoneDialog({
  isOpen,
  onClose,
  onSubmit,
  zoneName,
  onZoneNameChange,
  zonePrefix,
  onZonePrefixChange,
  saving,
}: AddZoneDialogProps) {
  const t = useTranslations('tables');

  return (
    <AdminModal
      isOpen={isOpen}
      onClose={onClose}
      title={t('modalAddZoneTitle')}
      description={t('modalAddZoneDesc')}
    >
      <form onSubmit={onSubmit} noValidate>
        <FieldGroup>
          <Row label={t('zoneNameLabel')} htmlFor="zone-name">
            <Input
              id="zone-name"
              value={zoneName}
              onChange={(e) => onZoneNameChange(e.target.value)}
              placeholder={t('zoneNamePlaceholder')}
              required
            />
          </Row>
          <Row label={t('zonePrefixLabel')} hint={t('zonePrefixHelp')} htmlFor="zone-prefix">
            <Input
              id="zone-prefix"
              value={zonePrefix}
              onChange={(e) => onZonePrefixChange(e.target.value)}
              placeholder={t('zonePrefixPlaceholder')}
              className="w-32 font-mono uppercase"
              required
            />
          </Row>
        </FieldGroup>
        <DialogFooter className="mt-6 gap-2 sm:gap-0">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button type="submit" size="sm" disabled={saving}>
            {saving && (
              <HugeiconsIcon
                icon={Loading03Icon}
                strokeWidth={1.5}
                size={16}
                className="animate-spin motion-reduce:animate-none"
              />
            )}
            {t('createZoneSubmit')}
          </Button>
        </DialogFooter>
      </form>
    </AdminModal>
  );
}
