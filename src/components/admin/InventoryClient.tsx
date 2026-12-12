'use client';

import { useState, useEffect, useRef } from 'react';
import { useSessionState } from '@/hooks/useSessionState';
import Link from 'next/link';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Alert02Icon,
  File02Icon,
  Package01Icon,
  PlusSignIcon,
  Search01Icon,
} from '@hugeicons/core-free-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useIngredients, useSuppliers } from '@/hooks/queries';
import { useRealtimeSubscription } from '@/hooks/useRealtimeSubscription';
import { useToast } from '@/components/ui/use-toast';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { ResponsiveDataTable } from '@/components/admin/ResponsiveDataTable';
import { useTranslations } from 'next-intl';
import { useStockTranslations } from '@/hooks/useStockTranslations';
import RoleGuard from '@/components/admin/RoleGuard';
import { usePermissions } from '@/hooks/usePermissions';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import InventoryFilters from '@/components/admin/inventory/InventoryFilters';
import InventoryMobileCard from '@/components/admin/inventory/InventoryMobileCard';
import InventoryFormModal from '@/components/admin/inventory/InventoryFormModal';
import InventoryAdjustModal from '@/components/admin/inventory/InventoryAdjustModal';
import InventoryLossModal from '@/components/admin/inventory/InventoryLossModal';
import { useInventoryColumns } from '@/components/admin/inventory/use-inventory-columns';
import { useInventoryActions } from '@/components/admin/inventory/use-inventory-actions';
import { useSound } from '@/contexts/SoundContext';
import { countStockLevels, getStockLevel, type StockLevel } from '@/lib/inventory/stock-level';

interface InventoryClientProps {
  tenantId: string;
  currency: string;
  tenantSlug: string;
}

export default function InventoryClient({ tenantId, currency, tenantSlug }: InventoryClientProps) {
  const [searchQuery, setSearchQuery] = useSessionState('inventory:searchQuery', '');
  // Niveaux combinables; liste vide = tous les produits.
  const [filterLevels, setFilterLevels] = useSessionState<StockLevel[]>(
    'inventory:filterLevels',
    [],
  );

  const { toast } = useToast();
  const t = useStockTranslations('inventory');
  const tc = useTranslations('common');
  const tr = useTranslations('reports');
  const queryClient = useQueryClient();

  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Low-stock bip reuses the shared notification sound (respects the tenant's
  // soundEnabled toggle + the audio-unlock gesture handled by SoundContext).
  const { play } = useSound();
  // Throttle per-ingredient bip to once every 30 seconds.
  const lastBipRef = useRef<Map<string, number>>(new Map());

  // TanStack Query for ingredients and suppliers
  const {
    data: ingredients = [],
    isLoading: isQueryLoading,
    isError,
    refetch,
  } = useIngredients(tenantId);
  const loading = !isMounted || isQueryLoading;
  const { data: activeSuppliers = [] } = useSuppliers(tenantId, { activeOnly: true });

  const {
    modalMode,
    selectedIngredient,
    formName,
    setFormName,
    formUnit,
    setFormUnit,
    formStock,
    setFormStock,
    formMinAlert,
    setFormMinAlert,
    formCostPerUnit,
    setFormCostPerUnit,
    formCategory,
    setFormCategory,
    formPurchaseUnit,
    setFormPurchaseUnit,
    formUnitsPerPurchase,
    setFormUnitsPerPurchase,
    adjustQty,
    setAdjustQty,
    adjustType,
    setAdjustType,
    adjustNotes,
    setAdjustNotes,
    adjustSupplierId,
    setAdjustSupplierId,
    adjustUnitCost,
    setAdjustUnitCost,
    receiveUnitMode,
    setReceiveUnitMode,
    lossQty,
    setLossQty,
    lossReason,
    setLossReason,
    lossNotes,
    setLossNotes,
    isSubmitting,
    confirmDeactivate,
    setConfirmDeactivate,
    openAdd,
    openEdit,
    openAdjust,
    openLoss,
    closeModal,
    handleSave,
    handleDeactivate,
    handleAdjust,
    handleRecordLoss,
  } = useInventoryActions(tenantId);

  // --- Realtime: ingredients updates with low-stock alerts -
  useRealtimeSubscription<Record<string, unknown>>({
    channelName: `inventory_${tenantId}`,
    table: 'ingredients',
    filter: `tenant_id=eq.${tenantId}`,
    onUpdate: (record) => {
      const stock = record.current_stock as number | undefined;
      const minAlert = record.min_stock_alert as number | undefined;
      if (stock != null && minAlert != null && stock <= minAlert && stock > 0) {
        // Throttle bip per ingredient: max once every 30 seconds
        const ingredientId = String(record.id ?? '');
        const now = Date.now();
        const lastBip = lastBipRef.current.get(ingredientId) ?? 0;
        if (now - lastBip > 30_000) {
          lastBipRef.current.set(ingredientId, now);
          play();
        }
        toast({
          title: t('lowStock'),
          description: `${String(record.name)} - ${String(stock)} ${String(record.unit || '')}`,
          variant: 'destructive',
        });
      }
    },
    onChange: () => {
      queryClient.invalidateQueries({ queryKey: ['ingredients', tenantId] });
    },
  });

  // Filtered list
  const filtered = ingredients.filter((ing) => {
    if (searchQuery && !ing.name.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    // Meme regle que le badge et les compteurs (getStockLevel): "Stock bas"
    // n'inclut pas les ruptures.
    if (filterLevels.length > 0 && !filterLevels.includes(getStockLevel(ing))) return false;
    return true;
  });

  // Ajouter, ajuster, declarer une perte = `inventory.edit` cote serveur. Le
  // chef (inventory.view) consulte le stock sans formulaire qui finit en refus.
  const canEdit = usePermissions().can('inventory.edit');
  const columns = useInventoryColumns(currency, openAdjust, openEdit, openLoss, canEdit);

  const levelCounts = countStockLevels(ingredients);

  // Aucun produit et aucune recherche ni filtre en cours: ce n'est pas une
  // recherche sans resultat, on invite a creer le premier produit.
  const isEmptyInventory = ingredients.length === 0 && !searchQuery && filterLevels.length === 0;

  return (
    <RoleGuard permission="inventory.view">
      <div className="h-full flex flex-col overflow-hidden">
        {/* Une seule rangee d'outils: recherche, puces de niveau, rapport, ajout. */}
        <div className="shrink-0">
          <AdminPageHeader
            title={t('inventory')}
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
                    placeholder={t('searchProduct')}
                    aria-label={t('searchProduct')}
                    className="pl-9"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>

                <InventoryFilters
                  levels={filterLevels}
                  setLevels={setFilterLevels}
                  lowCount={levelCounts.low}
                  outCount={levelCounts.out}
                  okCount={levelCounts.ok}
                />

                <div className="ml-auto flex items-center gap-2">
                  <Button asChild variant="outline" size="sm" className="shrink-0">
                    <Link
                      href={`/sites/${tenantSlug}/admin/inventory/reports`}
                      aria-label={tr('stockReportLink')}
                    >
                      <HugeiconsIcon icon={File02Icon} size={16} strokeWidth={1.5} />
                      <span className="hidden sm:inline">{tr('stockReportLink')}</span>
                    </Link>
                  </Button>
                  {canEdit && (
                    <Button onClick={openAdd} size="sm" className="shrink-0">
                      <HugeiconsIcon icon={PlusSignIcon} size={16} strokeWidth={1.5} />
                      {t('addIngredient')}
                    </Button>
                  )}
                </div>
              </>
            }
          />
        </div>

        {loading ? (
          <div className="flex-1 flex items-center justify-center text-app-text-secondary">
            {tc('loading')}
          </div>
        ) : isError ? (
          <div role="alert" className="flex-1 min-h-0 mt-4 flex flex-col justify-center">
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
            {/* Table / Cards */}
            <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide mt-4">
              {filtered.length === 0 ? (
                isEmptyInventory ? (
                  <AdminEmptyState
                    icon={Package01Icon}
                    title={t('noProductYetTitle')}
                    description={canEdit ? t('noProductYetCanEdit') : t('noProductYet')}
                    action={
                      canEdit ? (
                        <Button size="sm" onClick={openAdd}>
                          <HugeiconsIcon icon={PlusSignIcon} size={16} strokeWidth={1.5} />
                          {t('addIngredient')}
                        </Button>
                      ) : undefined
                    }
                  />
                ) : (
                  <AdminEmptyState
                    icon={Search01Icon}
                    title={t('noProductFound')}
                    description={t('noProductFoundDesc')}
                    action={
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setSearchQuery('');
                          setFilterLevels([]);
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
                  storageKey="inventory"
                  cardsBelowXl
                  mobileConfig={{
                    renderCard: (ing) => (
                      <InventoryMobileCard
                        ing={ing}
                        currency={currency}
                        onAdjust={openAdjust}
                        onEdit={openEdit}
                        onLoss={openLoss}
                        canEdit={canEdit}
                      />
                    ),
                  }}
                />
              )}
            </div>

            {/* Modal - Add / Edit */}
            <InventoryFormModal
              isOpen={modalMode === 'add' || modalMode === 'edit'}
              mode={modalMode}
              onClose={closeModal}
              formName={formName}
              setFormName={setFormName}
              formUnit={formUnit}
              setFormUnit={setFormUnit}
              formStock={formStock}
              setFormStock={setFormStock}
              formMinAlert={formMinAlert}
              setFormMinAlert={setFormMinAlert}
              formCostPerUnit={formCostPerUnit}
              setFormCostPerUnit={setFormCostPerUnit}
              formCategory={formCategory}
              setFormCategory={setFormCategory}
              formPurchaseUnit={formPurchaseUnit}
              setFormPurchaseUnit={setFormPurchaseUnit}
              formUnitsPerPurchase={formUnitsPerPurchase}
              setFormUnitsPerPurchase={setFormUnitsPerPurchase}
              confirmDeactivate={confirmDeactivate}
              setConfirmDeactivate={setConfirmDeactivate}
              isSubmitting={isSubmitting}
              handleSave={handleSave}
              handleDeactivate={handleDeactivate}
              originalUnit={selectedIngredient?.unit}
            />

            {/* Modal - Adjust Stock */}
            <InventoryAdjustModal
              isOpen={modalMode === 'adjust' && !!selectedIngredient}
              onClose={closeModal}
              selectedIngredient={selectedIngredient}
              adjustType={adjustType}
              setAdjustType={setAdjustType}
              adjustQty={adjustQty}
              setAdjustQty={setAdjustQty}
              adjustNotes={adjustNotes}
              setAdjustNotes={setAdjustNotes}
              adjustSupplierId={adjustSupplierId}
              setAdjustSupplierId={setAdjustSupplierId}
              adjustUnitCost={adjustUnitCost}
              setAdjustUnitCost={setAdjustUnitCost}
              receiveUnitMode={receiveUnitMode}
              setReceiveUnitMode={setReceiveUnitMode}
              activeSuppliers={activeSuppliers}
              isSubmitting={isSubmitting}
              handleAdjust={handleAdjust}
            />

            {/* Modal - Declare Loss */}
            <InventoryLossModal
              isOpen={modalMode === 'loss' && !!selectedIngredient}
              onClose={closeModal}
              selectedIngredient={selectedIngredient}
              lossReason={lossReason}
              setLossReason={setLossReason}
              lossQty={lossQty}
              setLossQty={setLossQty}
              lossNotes={lossNotes}
              setLossNotes={setLossNotes}
              isSubmitting={isSubmitting}
              handleRecordLoss={handleRecordLoss}
            />
          </>
        )}
      </div>
    </RoleGuard>
  );
}
