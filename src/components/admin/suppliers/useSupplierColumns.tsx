'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  CancelCircleIcon,
  Delete02Icon,
  PencilEdit01Icon,
  Tick02Icon,
} from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/admin/shared/StatusBadge';
import { SortableHeader } from '@/components/admin/ResponsiveDataTable';
import type { ColumnDef } from '@tanstack/react-table';
import type { Supplier } from '@/types/supplier.types';

interface UseSupplierColumnsArgs {
  openEdit: (supplier: Supplier) => void;
  handleToggleActive: (supplier: Supplier) => void;
  handleDelete: (supplierId: string) => void;
  deleteConfirm: string | null;
  setDeleteConfirm: (id: string | null) => void;
  /** `inventory.edit`: sans lui, pas de colonne d'actions (modifier, desactiver, supprimer). */
  canEdit: boolean;
}

// TanStack Table column definitions for the suppliers table.
export function useSupplierColumns({
  openEdit,
  handleToggleActive,
  handleDelete,
  deleteConfirm,
  setDeleteConfirm,
  canEdit,
}: UseSupplierColumnsArgs): ColumnDef<Supplier, unknown>[] {
  const t = useTranslations('suppliers');
  const tc = useTranslations('common');

  return useMemo<ColumnDef<Supplier, unknown>[]>(
    () => [
      {
        accessorKey: 'name',
        header: ({ column }) => <SortableHeader column={column}>{t('name')}</SortableHeader>,
        cell: ({ row }) => (
          <div className="min-w-0 max-w-[220px]">
            <p className="truncate font-medium text-app-text" title={row.original.name}>
              {row.original.name}
            </p>
            {row.original.contact_name && (
              <p
                className="truncate text-xs text-app-text-secondary"
                title={row.original.contact_name}
              >
                {row.original.contact_name}
              </p>
            )}
          </div>
        ),
      },
      {
        accessorKey: 'email',
        header: () => t('email'),
        cell: ({ row }) => (
          <span
            className="block max-w-[200px] truncate text-app-text-secondary"
            title={row.original.email || undefined}
          >
            {row.original.email || '-'}
          </span>
        ),
        enableSorting: false,
      },
      {
        accessorKey: 'phone',
        header: () => t('phone'),
        cell: ({ row }) => (
          <span
            className="block max-w-[160px] truncate text-app-text-secondary"
            title={row.original.phone || undefined}
          >
            {row.original.phone || '-'}
          </span>
        ),
        enableSorting: false,
      },
      {
        accessorKey: 'address',
        header: () => t('address'),
        cell: ({ row }) => (
          <span
            className="block max-w-48 truncate text-app-text-secondary"
            title={row.original.address || undefined}
          >
            {row.original.address || '-'}
          </span>
        ),
        enableSorting: false,
      },
      {
        id: 'status',
        header: () => <span className="w-full text-center block">{t('filterActive')}</span>,
        cell: ({ row }) => (
          <div className="text-center">
            <StatusBadge
              tone={row.original.is_active ? 'success' : 'neutral'}
              icon={row.original.is_active ? Tick02Icon : CancelCircleIcon}
            >
              {row.original.is_active ? t('active') : t('inactive')}
            </StatusBadge>
          </div>
        ),
        enableSorting: false,
      },
      ...(canEdit
        ? ([
            {
              id: 'actions',
              header: () => <span className="w-full text-right block">{t('edit')}</span>,
              cell: ({ row }) => {
                const supplier = row.original;
                return (
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => openEdit(supplier)}
                      className="gap-1 text-xs"
                    >
                      <HugeiconsIcon icon={PencilEdit01Icon} size={12} strokeWidth={1.5} />
                      {t('edit')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleToggleActive(supplier)}
                      className="text-xs"
                    >
                      {supplier.is_active ? t('disable') : t('enable')}
                    </Button>
                    {deleteConfirm === supplier.id ? (
                      <div className="flex gap-1">
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => handleDelete(supplier.id)}
                          className="text-xs"
                        >
                          {t('confirmAction')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setDeleteConfirm(null)}
                          className="text-xs"
                        >
                          {t('cancelAction')}
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setDeleteConfirm(supplier.id)}
                        title={tc('delete')}
                        className="text-xs text-status-error hover:text-status-error"
                      >
                        <HugeiconsIcon icon={Delete02Icon} size={12} strokeWidth={1.5} />
                      </Button>
                    )}
                  </div>
                );
              },
              enableSorting: false,
            },
          ] satisfies ColumnDef<Supplier>[])
        : []),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: openEdit/handleToggleActive/handleDelete are stable action handlers; the reactive values (t, deleteConfirm) are listed, and adding the handler identities would rebuild columns each render with no behavior change (2026-06-18)
    [t, tc, deleteConfirm, canEdit],
  );
}
