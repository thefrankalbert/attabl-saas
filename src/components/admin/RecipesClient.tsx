'use client';

import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { Alert02Icon } from '@hugeicons/core-free-icons';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useIngredients } from '@/hooks/queries';
import { usePermissions } from '@/hooks/usePermissions';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import AdminModal from '@/components/admin/AdminModal';
import RecipeImportExcel from '@/components/features/inventory/RecipeImportExcel';
import { useTranslations } from 'next-intl';
import { useStockTranslations } from '@/hooks/useStockTranslations';
import { createInventoryService } from '@/services/inventory.service';
import { createRecipeScopesService } from '@/services/recipe-scopes.service';
import { actionSetRecipe } from '@/app/actions/inventory';
import { ServiceError } from '@/services/errors';
import type { RecipeLineInput } from '@/types/inventory.types';
import RecipesToolbar from '@/components/admin/recipes/RecipesToolbar';
import RecipeDishList from '@/components/admin/recipes/RecipeDishList';
import RecipeEditorPanel from '@/components/admin/recipes/RecipeEditorPanel';
import {
  buildScopes,
  ingredientsByScope,
  linesFromRecipes,
  newLineId,
  parseQuantity,
  scopeIds,
  type MenuItem,
  type RecipeFilter,
  type RecipeLine,
  type RecipeScope,
} from '@/components/admin/recipes/types';

interface RecipesClientProps {
  tenantId: string;
}

/** Un ancien cache de l'appareil peut contenir {} (Set ecrit en JSON) au lieu du tableau. */
const recipeIdSet = (ids: unknown) => new Set<string>(Array.isArray(ids) ? ids : []);

export default function RecipesClient({ tenantId }: RecipesClientProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterRecipe, setFilterRecipe] = useState<RecipeFilter[]>([]);
  const [showImportModal, setShowImportModal] = useState(false);

  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [recipeLines, setRecipeLines] = useState<RecipeLine[]>([]);
  // Sections de la fiche: base du plat, puis une par taille et par supplement.
  const [scopes, setScopes] = useState<RecipeScope[]>([]);
  const [loadingRecipe, setLoadingRecipe] = useState(false);
  // Plat dont la fiche affichee vient bien de la base. Sans elle, enregistrer
  // enverrait une fiche vide (ou celle d'un autre plat) et effacerait la vraie.
  const [loadedItemId, setLoadedItemId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const { toast } = useToast();
  const t = useStockTranslations('inventory');
  const tc = useTranslations('common');
  const params = useParams();
  const siteSlug = typeof params?.site === 'string' ? params.site : '';
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const canEdit = can('inventory.edit');

  const supabase = createClient();
  const inventoryService = useMemo(() => createInventoryService(supabase), [supabase]);
  const scopesService = useMemo(() => createRecipeScopesService(supabase), [supabase]);

  const {
    data: ingredients = [],
    isError: ingredientsError,
    refetch: refetchIngredients,
  } = useIngredients(tenantId);

  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => {
    setIsMounted(true);
  }, []);

  const {
    data: recipeData,
    isLoading: isQueryLoading,
    isError: overviewError,
    refetch: refetchOverview,
  } = useQuery({
    queryKey: ['recipes-data', tenantId],
    queryFn: async () => {
      const svc = createInventoryService(createClient());
      const { menuItems, recipeItemIds } = await svc.getRecipesOverview(tenantId);
      // Un tableau, pas un Set: le cache de l'appareil est ecrit en JSON, ou un
      // Set devient {} (page a 0 fiche des la deuxieme visite, D190).
      return { menuItems: menuItems as MenuItem[], recipeIds: [...recipeItemIds] };
    },
    enabled: !!tenantId,
    // Une seule reprise: erreur + "Reessayer" plutot qu'un "Chargement..." sans fin.
    retry: 1,
  });

  const loading = !isMounted || isQueryLoading;

  const menuItems = recipeData?.menuItems ?? [];
  const itemsWithRecipes = recipeIdSet(recipeData?.recipeIds);

  // Guards against out-of-order responses: only the latest load may write state
  // (two quick clicks on different dishes would otherwise show dish A's recipe
  // under dish B's title when the slower request resolves last).
  const loadSeqRef = useRef(0);
  // Plat choisi a l'instant, lu a la fin d'un enregistrement.
  const selectedItemRef = useRef<string | null>(null);

  const loadRecipe = useCallback(
    async (menuItemId: string) => {
      const seq = ++loadSeqRef.current;
      setLoadingRecipe(true);
      setLoadedItemId(null);
      try {
        const [recipes, itemScopes] = await Promise.all([
          inventoryService.getRecipesForItem(menuItemId, tenantId),
          scopesService.getRecipeScopesForItem(menuItemId, tenantId),
        ]);
        if (seq !== loadSeqRef.current) return;
        setScopes(buildScopes(itemScopes));
        setRecipeLines(linesFromRecipes(recipes, tc('unknown')));
        setLoadedItemId(menuItemId);
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        // Jamais la fiche du plat precedent sous le titre de celui-ci.
        setRecipeLines([]);
        setScopes([]);
        const message = err instanceof ServiceError ? err.message : t('loadingRecipeError');
        toast({ title: message, variant: 'destructive' });
      } finally {
        if (seq === loadSeqRef.current) setLoadingRecipe(false);
      }
    },
    [tenantId, inventoryService, scopesService, toast, t, tc],
  );

  const editorPanelRef = useRef<HTMLDivElement | null>(null);

  const handleSelectItem = (itemId: string) => {
    if (selectedItemId === itemId) {
      selectedItemRef.current = null;
      loadSeqRef.current += 1;
      setSelectedItemId(null);
      setRecipeLines([]);
      setScopes([]);
      setLoadedItemId(null);
      setLoadingRecipe(false);
      return;
    }
    selectedItemRef.current = itemId;
    setSelectedItemId(itemId);
    loadRecipe(itemId);
    // On stacked layouts (mobile/tablet) the editor panel sits below the list,
    // out of view - bring it into view so tapping a dish gives visible feedback.
    // block:'nearest' makes this a no-op on the side-by-side desktop layout.
    requestAnimationFrame(() => {
      editorPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  // Un article ne figure qu'une fois par section (base, taille ou supplement).
  const usedByScope = useMemo(() => ingredientsByScope(recipeLines), [recipeLines]);

  const addLine = (scope: string) => {
    if (!canEdit) return;
    const used = usedByScope.get(scope);
    const nextIngredient = ingredients.find((ing) => !used?.has(ing.id));
    if (!nextIngredient) {
      toast({ title: t('recipeAllIngredientsUsed'), variant: 'destructive' });
      return;
    }
    setRecipeLines((prev) => [
      ...prev,
      {
        lineId: newLineId(),
        ingredient_id: nextIngredient.id,
        ingredient_name: nextIngredient.name,
        unit: nextIngredient.unit,
        quantity_needed: '',
        notes: '',
        scope,
      },
    ]);
  };

  const updateLine = (lineId: string, field: string, value: string | number | '') => {
    setRecipeLines((prev) =>
      prev.map((line) => {
        if (line.lineId !== lineId) return line;
        if (field === 'ingredient_id') {
          const ingredientId = value as string;
          if (
            prev.some(
              (l) =>
                l.lineId !== lineId && l.scope === line.scope && l.ingredient_id === ingredientId,
            )
          ) {
            return line;
          }
          const ing = ingredients.find((ig) => ig.id === ingredientId);
          return {
            ...line,
            ingredient_id: ingredientId,
            ingredient_name: ing?.name || '',
            unit: ing?.unit || '',
          };
        }
        return { ...line, [field]: value };
      }),
    );
  };

  const removeLine = (lineId: string) => {
    if (!canEdit) return;
    setRecipeLines((prev) => prev.filter((line) => line.lineId !== lineId));
  };

  const recipeLoaded = selectedItemId !== null && loadedItemId === selectedItemId;

  const handleSave = async () => {
    if (!selectedItemId || !recipeLoaded || !canEdit) return;

    const linesToSave = recipeLines.filter((line) => parseQuantity(line.quantity_needed) > 0);

    if (recipeLines.length > 0 && linesToSave.length === 0) {
      toast({ title: t('recipeQtyRequired'), variant: 'destructive' });
      return;
    }

    const lineKeys = linesToSave.map((line) => `${line.scope}|${line.ingredient_id}`);
    if (new Set(lineKeys).size !== lineKeys.length) {
      toast({ title: t('recipeDuplicateIngredient'), variant: 'destructive' });
      return;
    }

    const payload: RecipeLineInput[] = linesToSave.map((line) => ({
      ingredient_id: line.ingredient_id,
      quantity_needed: parseQuantity(line.quantity_needed),
      notes: line.notes.trim() || undefined,
      ...scopeIds(line.scope),
    }));

    setSaving(true);
    try {
      const r = await actionSetRecipe(tenantId, selectedItemId, payload);
      if (r.error) throw new Error(r.error);
      toast({ title: t('recipeSaved') });

      queryClient.setQueryData(
        ['recipes-data', tenantId],
        (prev: { menuItems: MenuItem[]; recipeIds: string[] } | undefined) => {
          if (!prev) return prev;
          const recipeIds = recipeIdSet(prev.recipeIds);
          if (payload.length > 0) {
            recipeIds.add(selectedItemId);
          } else {
            recipeIds.delete(selectedItemId);
          }
          return { ...prev, recipeIds: [...recipeIds] };
        },
      );

      await queryClient.invalidateQueries({ queryKey: ['recipes-data', tenantId] });
      // Un autre plat choisi entre-temps garde sa propre fiche. Le meme plat,
      // meme quitte puis repris, est relu: sa lecture a pu preceder l'ecriture.
      if (selectedItemRef.current === selectedItemId) await loadRecipe(selectedItemId);
    } catch (err) {
      const message = err instanceof ServiceError ? err.message : t('recipeSaveError');
      toast({ title: message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const handleImportComplete = () => {
    queryClient.invalidateQueries({ queryKey: ['recipes-data', tenantId] });
    refetchIngredients();
    if (selectedItemId) loadRecipe(selectedItemId);
  };

  const filteredItems = menuItems.filter((item) => {
    if (searchQuery && !item.name.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    if (
      filterRecipe.length > 0 &&
      !filterRecipe.includes(itemsWithRecipes.has(item.id) ? 'with' : 'without')
    )
      return false;
    return true;
  });

  const withCount = menuItems.filter((m) => itemsWithRecipes.has(m.id)).length;
  const selectedItem = menuItems.find((m) => m.id === selectedItemId);
  const inventoryHref = siteSlug ? `/sites/${siteSlug}/admin/inventory` : '/admin/inventory';

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="shrink-0 space-y-4">
        <AdminPageHeader title={t('recipesTech')} />

        <RecipesToolbar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          filterRecipe={filterRecipe}
          onFilterChange={setFilterRecipe}
          canEdit={canEdit}
          onImportClick={() => setShowImportModal(true)}
          counts={{ with: withCount, without: menuItems.length - withCount }}
        />
      </div>

      {loading ? (
        <div className="flex-1 flex items-center justify-center text-app-text-secondary">
          {tc('loading')}
        </div>
      ) : overviewError || ingredientsError ? (
        <div role="alert" className="mt-4 flex min-h-0 flex-1 flex-col justify-center">
          <AdminEmptyState
            icon={Alert02Icon}
            title={tc('loadingError')}
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (overviewError) refetchOverview();
                  if (ingredientsError) refetchIngredients();
                }}
              >
                {tc('retry')}
              </Button>
            }
          />
        </div>
      ) : (
        <>
          {(ingredients.length === 0 || !canEdit) && (
            <div className="shrink-0 mt-4 space-y-4">
              {ingredients.length === 0 && (
                <div className="flex flex-wrap items-center gap-2 text-sm text-app-text-secondary">
                  <span>{t('addProductsFirst')}</span>
                  {siteSlug && (
                    <Button variant="link" size="sm" className="h-auto p-0" asChild>
                      <Link href={inventoryHref}>{t('goToInventory')}</Link>
                    </Button>
                  )}
                </div>
              )}
              {!canEdit && (
                <p className="text-sm text-app-text-secondary">{t('recipeReadOnlyHint')}</p>
              )}
            </div>
          )}
          {/* Stacked (mobile/tablet): this wrapper is THE single page scroller.
              Side-by-side (@3xl): wrapper stops scrolling, each panel fills the
              height and scrolls its own list internally - no nested scroll. */}
          <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden scrollbar-hide mt-4 sm:mt-6 pb-4 lg:pb-0">
            <div className="flex flex-col lg:flex-row gap-4 lg:gap-6 lg:h-full lg:min-h-0">
              <RecipeDishList
                filteredItems={filteredItems}
                itemsWithRecipes={itemsWithRecipes}
                selectedItemId={selectedItemId}
                onSelectItem={handleSelectItem}
                coverage={{ done: withCount, total: menuItems.length }}
              />

              <RecipeEditorPanel
                panelRef={editorPanelRef}
                selectedItemId={selectedItemId}
                selectedItem={selectedItem}
                loadingRecipe={loadingRecipe}
                recipeLines={recipeLines}
                scopes={scopes}
                ingredients={ingredients}
                usedByScope={usedByScope}
                canEdit={canEdit}
                inventoryHref={inventoryHref}
                saving={saving}
                recipeLoaded={recipeLoaded}
                onUpdateLine={updateLine}
                onRemoveLine={removeLine}
                onAddLine={addLine}
                onSave={handleSave}
              />
            </div>
          </div>
        </>
      )}

      {/* Import fiches techniques Modal */}
      <AdminModal
        isOpen={showImportModal}
        onClose={() => setShowImportModal(false)}
        title={t('importTechnicalSheets')}
        size="lg"
      >
        {showImportModal && (
          <RecipeImportExcel
            onImportComplete={handleImportComplete}
            onCancel={() => setShowImportModal(false)}
          />
        )}
      </AdminModal>
    </div>
  );
}
