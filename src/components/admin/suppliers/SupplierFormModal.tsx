'use client';

import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { FieldGroup } from '@/components/ui/field';
import AdminModal from '@/components/admin/AdminModal';
import { Row } from '@/components/shared/FieldRow';
import type { SupplierFormController } from './useSupplierForm';

interface SupplierFormModalProps {
  form: SupplierFormController;
}

// Add / Edit supplier modal, driven by the useSupplierForm controller.
export default function SupplierFormModal({ form }: SupplierFormModalProps) {
  const t = useTranslations('suppliers');

  const handleClose = () => {
    form.setModalMode(null);
    form.resetForm();
  };

  return (
    <AdminModal
      isOpen={form.modalMode !== null}
      onClose={handleClose}
      title={form.modalMode === 'add' ? t('addSupplierTitle') : t('editSupplierTitle')}
      description={t('formDesc')}
    >
      <FieldGroup>
        <Row label={t('nameLabel')} htmlFor="supplier-name">
          <Input
            id="supplier-name"
            value={form.formName}
            onChange={(e) => form.setFormName(e.target.value)}
            placeholder={t('namePlaceholder')}
            autoFocus
          />
        </Row>
        <Row label={t('contactPerson')} htmlFor="supplier-contact">
          <Input
            id="supplier-contact"
            value={form.formContact}
            onChange={(e) => form.setFormContact(e.target.value)}
            placeholder={t('contactPlaceholder')}
          />
        </Row>
        <Row label={t('phoneLabel')} htmlFor="supplier-phone">
          <Input
            id="supplier-phone"
            value={form.formPhone}
            onChange={(e) => form.setFormPhone(e.target.value)}
            placeholder="+237..."
          />
        </Row>
        <Row label={t('emailLabel')} htmlFor="supplier-email">
          <Input
            id="supplier-email"
            type="email"
            value={form.formEmail}
            onChange={(e) => form.setFormEmail(e.target.value)}
            placeholder="contact@..."
          />
        </Row>
        <Row label={t('addressLabel')} htmlFor="supplier-address">
          <Input
            id="supplier-address"
            value={form.formAddress}
            onChange={(e) => form.setFormAddress(e.target.value)}
            placeholder={t('addressPlaceholder')}
          />
        </Row>
        <Row label={t('notesLabel')} htmlFor="supplier-notes">
          <Input
            id="supplier-notes"
            value={form.formNotes}
            onChange={(e) => form.setFormNotes(e.target.value)}
            placeholder={t('notesPlaceholder')}
          />
        </Row>
      </FieldGroup>

      <DialogFooter className="mt-6 gap-2 sm:gap-0">
        <Button variant="ghost" onClick={handleClose}>
          {t('cancelAction')}
        </Button>
        <Button onClick={form.handleSave} disabled={form.isSubmitting} variant="default">
          {t('save')}
        </Button>
      </DialogFooter>
    </AdminModal>
  );
}
