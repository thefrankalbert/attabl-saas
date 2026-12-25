'use client';

import { useState, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowDown01Icon,
  Delete02Icon,
  Download01Icon,
  Pdf01Icon,
  PlusSignIcon,
  Search01Icon,
  Upload01Icon,
  Xls01Icon,
} from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Kbd } from '@/components/ui/kbd';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import AdminModal from '@/components/admin/AdminModal';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import { useMenusData } from '@/hooks/useMenusData';
import type { MenuFormData } from '@/hooks/useMenusData';
import { useConfirmDialog } from '@/hooks/useConfirmDialog';
import MenuForm from '@/components/features/menus/MenuForm';
import MenuCreationWizard from '@/components/features/menus/MenuCreationWizard';
import MenuImportExcel from '@/components/features/menus/MenuImportExcel';
import MenuImportPDF from '@/components/features/menus/MenuImportPDF';
import MenusTable from '@/components/features/menus/MenusTable';
import RoleGuard from '@/components/admin/RoleGuard';
import { usePermissions } from '@/hooks/usePermissions';
import type { Menu, Venue, CurrencyCode } from '@/types/admin.types';

interface MenusClientProps {
  tenantId: string;
  tenantSlug: string;
  initialMenus: Menu[];
  venues: Venue[];
  currency?: CurrencyCode;
}

export default function MenusClient({
  tenantId,
  tenantSlug,
  initialMenus,
  venues,
  currency = 'XAF',
}: MenusClientProps) {
  const t = useTranslations('menus');
  const tc = useTranslations('common');
  // Liste consultable avec `menu.view`; import, creation et suppression = `menu.edit`.
  const canEdit = usePermissions().can('menu.edit');
  const { confirm, Dialog: ConfirmDialog } = useConfirmDialog();

  const confirmWithMessage = useCallback(
    (message: string) =>
      confirm({
        title: tc('delete'),
        description: message,
        confirmLabel: tc('delete'),
        cancelLabel: tc('cancel'),
        destructive: true,
      }),
    [confirm, tc],
  );

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [showWizard, setShowWizard] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showPdfImportModal, setShowPdfImportModal] = useState(false);
  const [editingMenu, setEditingMenu] = useState<Menu | null>(null);
  const [parentMenuId, setParentMenuId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Data hook
  const {
    menus,
    loading,
    searchQuery,
    setSearchQuery,
    isLimitReached,
    maxMenus,
    createMenu,
    updateMenu,
    deleteMenu,
    deleteMultiple,
    toggleActive,
    reorder,
    loadMenus,
  } = useMenusData({ tenantId, tenantSlug, initialMenus, confirm: confirmWithMessage });

  // --- Selection ----------------------------------------

  const toggleSelect = useCallback((menuId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(menuId)) next.delete(menuId);
      else next.add(menuId);
      return next;
    });
  }, []);

  const handleDeleteSelected = async () => {
    const ids = Array.from(selectedIds);
    await deleteMultiple(ids);
    setSelectedIds(new Set());
  };

  // --- Modal openers -------------------------------------

  const openNewMenuModal = useCallback((parentId?: string) => {
    if (parentId) {
      // Sub-menu: use the simple modal (no wizard)
      setEditingMenu(null);
      setParentMenuId(parentId);
      setShowModal(true);
    } else {
      // Top-level menu: use the wizard
      setShowWizard(true);
    }
  }, []);

  const openEditMenuModal = useCallback((menu: Menu) => {
    setEditingMenu(menu);
    setParentMenuId(null);
    setShowModal(true);
  }, []);

  // --- Form submit handler ------------------------------

  const handleFormSubmit = async (data: MenuFormData) => {
    try {
      if (editingMenu) {
        await updateMenu(editingMenu.id, data);
      } else {
        await createMenu(data);
      }
      setShowModal(false);
    } catch {
      // Error already toasted by hook - keep modal open
    }
  };

  return (
    <RoleGuard permission="menu.view">
      <div className="h-full flex flex-col overflow-hidden">
        <div className="shrink-0 space-y-4">
          <AdminPageHeader
            title={t('title')}
            actions={
              <>
                <div className="relative w-full max-w-xs">
                  <HugeiconsIcon
                    icon={Search01Icon}
                    size={16}
                    strokeWidth={1.5}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-app-text-muted"
                  />
                  <Input
                    data-search-input
                    placeholder={t('searchPlaceholder')}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="h-9 pl-9 md:pr-9"
                  />
                  {/* Le raccourci / existe deja (useKeyboardShortcuts: focus sur [data-search-input]). */}
                  <Kbd className="absolute right-2 top-2 hidden md:inline-flex">/</Kbd>
                </div>
                {canEdit && (
                  <div className="ml-auto flex items-center gap-2">
                    {selectedIds.size > 0 && (
                      <Button
                        onClick={handleDeleteSelected}
                        variant="outline"
                        size="sm"
                        title={tc('delete')}
                        aria-label={tc('delete')}
                        className="shrink-0 text-status-error hover:bg-status-error-bg hover:text-status-error"
                      >
                        <HugeiconsIcon icon={Delete02Icon} size={16} strokeWidth={1.5} />
                      </Button>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          className="shrink-0"
                          aria-label={t('importMenu')}
                        >
                          <HugeiconsIcon icon={Upload01Icon} size={16} strokeWidth={1.5} />
                          <span className="hidden sm:inline">{t('importMenu')}</span>
                          <HugeiconsIcon icon={ArrowDown01Icon} size={14} strokeWidth={1.5} />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setShowImportModal(true)}>
                          <HugeiconsIcon icon={Xls01Icon} size={16} strokeWidth={1.5} />
                          {t('importExcel')}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setShowPdfImportModal(true)}>
                          <HugeiconsIcon icon={Pdf01Icon} size={16} strokeWidth={1.5} />
                          {t('importPdf')}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem asChild>
                          <a href="/api/menu-import" download>
                            <HugeiconsIcon icon={Download01Icon} size={16} strokeWidth={1.5} />
                            {t('downloadTemplate')}
                          </a>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <Button
                      onClick={() => openNewMenuModal()}
                      aria-label={t('newMenu')}
                      variant="default"
                      size="sm"
                      disabled={isLimitReached}
                      className="shrink-0"
                    >
                      <HugeiconsIcon icon={PlusSignIcon} size={16} strokeWidth={1.5} />
                      <span className="hidden sm:inline">{t('newMenu')}</span>
                    </Button>
                  </div>
                )}
              </>
            }
          />

          {/* Limit warning */}
          {isLimitReached && (
            <div className="rounded-lg border border-status-warning/20 bg-status-warning-bg px-4 py-2">
              <p className="text-xs text-status-warning font-medium">
                {t('limitReached', { max: maxMenus })}{' '}
                <Link
                  href={`/sites/${tenantSlug}/admin/subscription`}
                  className="underline font-bold"
                >
                  {t('upgradeToPremium')}
                </Link>
              </p>
            </div>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide mt-4 sm:mt-6">
          {/* Menu list */}
          <MenusTable
            tenantSlug={tenantSlug}
            menus={menus}
            searchQuery={searchQuery}
            onClearSearch={() => setSearchQuery('')}
            loading={loading}
            selectedIds={selectedIds}
            onToggleSelect={toggleSelect}
            onEdit={openEditMenuModal}
            onDelete={deleteMenu}
            onToggle={toggleActive}
            onAddChild={(parentId) => openNewMenuModal(parentId)}
            onReorder={reorder}
            onCreateFirst={() => openNewMenuModal()}
          />
        </div>

        {/* Create/Edit Modal */}
        <AdminModal
          isOpen={showModal}
          onClose={() => setShowModal(false)}
          title={editingMenu ? t('editMenuTitle') : t('newMenuTitle')}
          size="lg"
        >
          {showModal && (
            <MenuForm
              key={editingMenu?.id ?? 'new'}
              editingMenu={editingMenu}
              menus={menus}
              venues={venues}
              parentMenuId={parentMenuId}
              onSubmit={handleFormSubmit}
              onCancel={() => setShowModal(false)}
            />
          )}
        </AdminModal>

        {/* Import Excel Modal */}
        <AdminModal
          isOpen={showImportModal}
          onClose={() => setShowImportModal(false)}
          title={t('importExcel')}
          size="lg"
        >
          {showImportModal && (
            <MenuImportExcel
              menus={menus}
              onImportComplete={loadMenus}
              onCancel={() => setShowImportModal(false)}
            />
          )}
        </AdminModal>

        {/* Import PDF Modal */}
        <AdminModal
          isOpen={showPdfImportModal}
          onClose={() => setShowPdfImportModal(false)}
          title={t('importPdfTitle')}
          size="lg"
        >
          {showPdfImportModal && (
            <MenuImportPDF
              menus={menus}
              onImportComplete={loadMenus}
              onCancel={() => setShowPdfImportModal(false)}
            />
          )}
        </AdminModal>

        {/* Creation Wizard */}
        <MenuCreationWizard
          isOpen={showWizard}
          onClose={() => setShowWizard(false)}
          tenantId={tenantId}
          tenantSlug={tenantSlug}
          menus={menus}
          venues={venues}
          currency={currency}
          onCreateMenu={createMenu}
          onComplete={loadMenus}
        />
        {ConfirmDialog}
      </div>
    </RoleGuard>
  );
}
