'use client';

import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  CancelCircleIcon,
  Delete02Icon,
  PencilEdit01Icon,
  Tick02Icon,
} from '@hugeicons/core-free-icons';
import { StatusBadge } from '@/components/admin/shared/StatusBadge';
import { Button } from '@/components/ui/button';
import type { Supplier } from '@/types/supplier.types';

interface SupplierCardProps {
  supplier: Supplier;
  openEdit: (supplier: Supplier) => void;
  onToggleActive: (supplier: Supplier) => void;
  /** `inventory.edit`: sans lui, la carte est en lecture seule (pas de modifier/desactiver). */
  canEdit: boolean;
  confirmingDelete: boolean;
  setDeleteConfirm: (supplierId: string | null) => void;
  onDelete: (supplierId: string) => void;
}

// Mobile card view for a single supplier (ResponsiveDataTable mobileConfig.renderCard).
export default function SupplierCard({
  supplier,
  openEdit,
  onToggleActive,
  canEdit,
  confirmingDelete,
  setDeleteConfirm,
  onDelete,
}: SupplierCardProps) {
  const t = useTranslations('suppliers');
  const tc = useTranslations('common');

  return (
    <div className="bg-app-card border border-app-border rounded-xl p-4 space-y-3">
      {/* Row 1: Name + Status */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium text-app-text break-words">{supplier.name}</p>
          {supplier.contact_name && (
            <p className="text-xs text-app-text-secondary">{supplier.contact_name}</p>
          )}
        </div>
        <StatusBadge
          tone={supplier.is_active ? 'success' : 'neutral'}
          icon={supplier.is_active ? Tick02Icon : CancelCircleIcon}
          className="shrink-0"
        >
          {supplier.is_active ? t('active') : t('inactive')}
        </StatusBadge>
      </div>

      {/* Row 2: Contact info */}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-app-text-secondary">
        {supplier.phone && <span>{supplier.phone}</span>}
        {supplier.email && <span className="break-all">{supplier.email}</span>}
        {supplier.address && <span className="w-full break-words">{supplier.address}</span>}
      </div>

      {/* Row 3: Actions */}
      {canEdit && (
        <div className="flex flex-wrap justify-end gap-1 pt-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => openEdit(supplier)}
            className="gap-1 text-xs min-h-[44px]"
          >
            <HugeiconsIcon icon={PencilEdit01Icon} size={12} strokeWidth={1.5} />
            {t('edit')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onToggleActive(supplier)}
            className="text-xs min-h-[44px]"
          >
            {supplier.is_active ? t('disable') : t('enable')}
          </Button>
          {confirmingDelete ? (
            <>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => onDelete(supplier.id)}
                className="text-xs min-h-[44px]"
              >
                {t('confirmAction')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setDeleteConfirm(null)}
                className="text-xs min-h-[44px]"
              >
                {t('cancelAction')}
              </Button>
            </>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setDeleteConfirm(supplier.id)}
              aria-label={tc('delete')}
              title={tc('delete')}
              className="min-h-[44px] min-w-[44px] text-status-error hover:text-status-error"
            >
              <HugeiconsIcon icon={Delete02Icon} size={14} strokeWidth={1.5} />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
