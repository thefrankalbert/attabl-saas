'use client';

import { useState, useEffect } from 'react';
import { useSessionState } from '@/hooks/useSessionState';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Alert02Icon,
  DeliveryTruck01Icon,
  Download01Icon,
  PlusSignIcon,
  Search01Icon,
  Upload01Icon,
} from '@hugeicons/core-free-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useSuppliers } from '@/hooks/queries';
import { useToast } from '@/components/ui/use-toast';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { FilterChips } from '@/components/admin/shared/FilterChips';
import { ResponsiveDataTable } from '@/components/admin/ResponsiveDataTable';
import AdminModal from '@/components/admin/AdminModal';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import SupplierImportExcel from '@/components/features/inventory/SupplierImportExcel';
import { actionUpdateSupplier, actionDeleteSupplier } from '@/app/actions/suppliers';
import RoleGuard from '@/components/admin/RoleGuard';
import { usePermissions } from '@/hooks/usePermissions';
import type { Supplier } from '@/types/supplier.types';
import { useSupplierForm } from './suppliers/useSupplierForm';
import { useSupplierColumns } from './suppliers/useSupplierColumns';
import SupplierCard from './suppliers/SupplierCard';
import SupplierFormModal from './suppliers/SupplierFormModal';

type SupplierStatus = 'active' | 'inactive';

interface SuppliersClientProps {
  tenantId: string;
}

export default function SuppliersClient({ tenantId }: SuppliersClientProps) {
  const [searchQuery, setSearchQuery] = useSessionState('suppliers:searchQuery', '');
  // Statuts combinables; vide ou les deux = tous les fournisseurs.
  const [filterStatus, setFilterStatus] = useSessionState<SupplierStatus[]>(
    'suppliers:filterStatus',
    [],
  );

  const [showImportModal, setShowImportModal] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  const { toast } = useToast();
  const t = useTranslations('suppliers');
  const tc = useTranslations('common');
  const ti = useTranslations('inventoryImport');
  const queryClient = useQueryClient();

  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => {
    setIsMounted(true);
  }, []);

  // TanStack Query for suppliers
  const {
    data: suppliers = [],
    isLoading: isQueryLoading,
    isError,
    refetch,
  } = useSuppliers(tenantId);
  const loading = !isMounted || isQueryLoading;

  const loadSuppliers = () => {
    queryClient.invalidateQueries({ queryKey: ['suppliers', tenantId] });
  };

  // Modifier, desactiver, supprimer, ajouter et importer = `inventory.edit` cote
  // serveur. Le chef (inventory.view) consulte les fournisseurs sans boutons qui
  // finissent en "Permissions insuffisantes".
  const canEdit = usePermissions().can('inventory.edit');

  const form = useSupplierForm(tenantId, loadSuppliers);
  const { openAdd, openEdit } = form;

  const filtered = suppliers.filter((s) => {
    if (filterStatus.length > 0 && !filterStatus.includes(s.is_active ? 'active' : 'inactive'))
      return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        s.name.toLowerCase().includes(q) ||
        s.contact_name?.toLowerCase().includes(q) ||
        s.email?.toLowerCase().includes(q) ||
        s.phone?.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const activeCount = suppliers.filter((s) => s.is_active).length;

  const handleToggleActive = async (supplier: Supplier) => {
    try {
      const r = await actionUpdateSupplier(tenantId, supplier.id, {
        is_active: !supplier.is_active,
      });
      if (r.error) throw new Error(r.error);
      toast({ title: supplier.is_active ? t('supplierDisabled') : t('supplierEnabled') });
      loadSuppliers();
    } catch {
      toast({ title: tc('error'), variant: 'destructive' });
    }
  };

  const handleDelete = async (supplierId: string) => {
    try {
      const r = await actionDeleteSupplier(tenantId, supplierId);
      if (r.error) throw new Error(r.error);
      toast({ title: t('supplierDeleted') });
      setDeleteConfirm(null);
      loadSuppliers();
    } catch {
      toast({ title: t('deleteError'), variant: 'destructive' });
    }
  };

  const columns = useSupplierColumns({
    openEdit,
    handleToggleActive,
    handleDelete,
    deleteConfirm,
    setDeleteConfirm,
    canEdit,
  });

  return (
    <RoleGuard permission="inventory.view">
      <div className="h-full flex flex-col overflow-hidden">
        <div className="shrink-0 space-y-4">
          <AdminPageHeader
            title={t('title')}
            actions={
              <>
                <div className="relative w-full shrink-0 md:w-auto md:min-w-48 md:max-w-xs">
                  <HugeiconsIcon
                    icon={Search01Icon}
                    size={16}
                    strokeWidth={1.5}
                    className="absolute left-2.5 top-2.5 text-app-text-muted"
                  />
                  <Input
                    data-search-input
                    placeholder={t('searchPlaceholder')}
                    aria-label={t('searchPlaceholder')}
                    className="pl-9"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>

                <FilterChips
                  options={[
                    { value: 'active', label: t('filterActive'), count: activeCount },
                    {
                      value: 'inactive',
                      label: t('filterInactive'),
                      count: suppliers.length - activeCount,
                    },
                  ]}
                  value={filterStatus}
                  onChange={setFilterStatus}
                  ariaLabel={t('filterByStatus')}
                  clearLabel={t('clearFilters')}
                />

                <div className="ml-auto flex flex-wrap items-center gap-2">
                  <Button asChild variant="outline" size="sm" className="shrink-0">
                    <a href="/api/supplier-import" download>
                      <HugeiconsIcon icon={Download01Icon} size={16} strokeWidth={1.5} />
                      {ti('downloadTemplate')}
                    </a>
                  </Button>

                  {canEdit && (
                    <Button
                      onClick={() => setShowImportModal(true)}
                      variant="outline"
                      size="sm"
                      className="shrink-0"
                    >
                      <HugeiconsIcon icon={Upload01Icon} size={16} strokeWidth={1.5} />
                      {t('importExcel')}
                    </Button>
                  )}

                  {canEdit && (
                    <Button onClick={openAdd} size="sm" className="shrink-0">
                      <HugeiconsIcon icon={PlusSignIcon} size={16} strokeWidth={1.5} />
                      {t('addSupplier')}
                    </Button>
                  )}
                </div>
              </>
            }
          />
        </div>

        {loading ? (
          <div className="flex-1 flex items-center justify-center text-app-text-secondary">
            {t('loadingSuppliers')}
          </div>
        ) : isError ? (
          <div role="alert" className="mt-4 flex min-h-0 flex-1 flex-col justify-center">
            <AdminEmptyState
              icon={Alert02Icon}
              title={tc('loadingError')}
              action={
                <Button variant="outline" size="sm" onClick={() => refetch()}>
                  {tc('retry')}
                </Button>
              }
            />
          </div>
        ) : (
          <>
            <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide mt-4">
              {filtered.length === 0 ? (
                suppliers.length === 0 ? (
                  <AdminEmptyState
                    icon={DeliveryTruck01Icon}
                    title={t('noSuppliersTitle')}
                    description={t('noSuppliersDesc')}
                    action={
                      canEdit ? (
                        <Button size="sm" onClick={openAdd}>
                          <HugeiconsIcon icon={PlusSignIcon} size={16} strokeWidth={1.5} />
                          {t('addSupplier')}
                        </Button>
                      ) : undefined
                    }
                  />
                ) : (
                  <AdminEmptyState
                    icon={Search01Icon}
                    title={t('noSuppliersFound')}
                    description={t('noSuppliersFoundDesc')}
                    action={
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setSearchQuery('');
                          setFilterStatus([]);
                        }}
                      >
                        {t('clearFilters')}
                      </Button>
                    }
                  />
                )
              ) : (
                <ResponsiveDataTable
                  columns={columns}
                  data={filtered}
                  storageKey="suppliers"
                  cardsBelowXl
                  mobileConfig={{
                    renderCard: (supplier) => (
                      <SupplierCard
                        supplier={supplier}
                        openEdit={openEdit}
                        onToggleActive={handleToggleActive}
                        canEdit={canEdit}
                        confirmingDelete={deleteConfirm === supplier.id}
                        setDeleteConfirm={setDeleteConfirm}
                        onDelete={handleDelete}
                      />
                    ),
                  }}
                />
              )}
            </div>

            {/* Modal - Add / Edit */}
            <SupplierFormModal form={form} />
          </>
        )}

        {/* Import Excel Modal */}
        <AdminModal
          isOpen={showImportModal}
          onClose={() => setShowImportModal(false)}
          title={t('importExcel')}
          size="lg"
        >
          {showImportModal && (
            <SupplierImportExcel
              onImportComplete={loadSuppliers}
              onCancel={() => setShowImportModal(false)}
            />
          )}
        </AdminModal>
      </div>
    </RoleGuard>
  );
}
