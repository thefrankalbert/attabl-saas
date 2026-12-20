'use client';

import { useState, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { PlusSignIcon } from '@hugeicons/core-free-icons';
import { Cancel01Icon } from '@hugeicons/core-free-icons';
import type { OnboardingData } from '@/app/onboarding/page';
import { compressImage } from '@/lib/image-compress';
import { logger } from '@/lib/logger';
import { MenuCategoryPanel } from './menu/MenuCategoryPanel';
import { KINDS, type KindKey } from './menu/menu-presets';
import { Ico, StepTitle, placeTypeOf } from './onboarding-ui';
import { type Category, buildCategoriesFromData } from './menu/menu-data';
import { sameCategoryName, suggestedCategoryKeys } from './menu/category-suggestions';
import { withOnboardingSite } from '@/lib/onboarding/site-param';

interface MenuStepProps {
  data: OnboardingData;
  updateData: (data: Partial<OnboardingData>) => void;
}

export function MenuStep({ data, updateData }: MenuStepProps) {
  const t = useTranslations('onboarding');
  const tc = useTranslations('common');
  const [uploadingItemId, setUploadingItemId] = useState<string | null>(null);
  const [categoryPendingDelete, setCategoryPendingDelete] = useState<string | null>(null);
  const [categories, setCategories] = useState<Category[]>(() =>
    buildCategoriesFromData(data.menuItems),
  );
  const [activeId, setActiveId] = useState<string | undefined>(categories[0]?.id);
  const active = categories.find((c) => c.id === activeId) ?? categories[0];

  // Rubriques encore proposables: ni deja presentes dans la carte, ni au-dela
  // du plafond de 5 categories. Le plafond ne s'applique pas tant que la
  // premiere categorie est vide, puisqu'un appui la nomme au lieu d'en creer.
  const premiereCategorieVide =
    categories.length === 1 &&
    categories[0].name.trim() === '' &&
    categories[0].items.every((item) => !item.name.trim() && !item.price.trim());

  const suggestionsDisponibles =
    categories.length >= 5 && !premiereCategorieVide
      ? []
      : suggestedCategoryKeys(data.establishmentType)
          .map((key) => ({ key, name: t(`categorySuggestions.${key}`) }))
          .filter(({ name }) => !categories.some((c) => sameCategoryName(c.name, name)));

  const syncToParent = useCallback(
    (cats: Category[]) => {
      const menuItems: OnboardingData['menuItems'] = [];
      for (const cat of cats) {
        for (const item of cat.items) {
          if (item.name.trim() || parseFloat(item.price) > 0) {
            menuItems.push({
              name: item.name,
              price: parseFloat(item.price) || 0,
              category: cat.name,
              imageUrl: item.imageUrl,
            });
          }
        }
      }
      updateData({
        menuItems,
        menuOption: menuItems.length > 0 ? 'manual' : 'skip',
      });
    },
    [updateData],
  );

  const addCategory = () => {
    if (categories.length >= 5) return;
    const updated = [
      ...categories,
      {
        id: crypto.randomUUID(),
        name: '',
        items: [{ id: crypto.randomUUID(), name: '', price: '' }],
      },
    ];
    setCategories(updated);
    syncToParent(updated);
    setActiveId(updated[updated.length - 1].id);
  };

  /**
   * Ajoute une rubrique proposee. Devant une case vide, un restaurateur
   * recopie sa carte papier et cree des sous-categories ("Grillades", "Jus
   * naturels") la ou on attend des rubriques generales.
   *
   * La premiere categorie est pre-creee vide: la nommer plutot qu'en ajouter
   * une deuxieme, sinon le premier appui laisse une rubrique sans nom en tete
   * de carte.
   */
  const addSuggestedCategory = (name: string) => {
    const premiereVide =
      categories.length === 1 &&
      categories[0].name.trim() === '' &&
      categories[0].items.every((item) => !item.name.trim() && !item.price.trim());

    if (premiereVide) {
      const updated = categories.map((c, index) => (index === 0 ? { ...c, name } : c));
      setCategories(updated);
      syncToParent(updated);
      return;
    }

    if (categories.length >= 5) return;
    const updated = [
      ...categories,
      {
        id: crypto.randomUUID(),
        name,
        items: [{ id: crypto.randomUUID(), name: '', price: '' }],
      },
    ];
    setCategories(updated);
    syncToParent(updated);
    setActiveId(updated[updated.length - 1].id);
  };

  const requestDeleteCategory = (categoryId: string) => {
    const category = categories.find((c) => c.id === categoryId);
    const hasDishes = category?.items.some((item) => item.name.trim() || item.price.trim());
    if (hasDishes) {
      setCategoryPendingDelete(categoryId);
      return;
    }
    deleteCategory(categoryId);
  };

  const deleteCategory = (categoryId: string) => {
    const updated = categories.filter((c) => c.id !== categoryId);
    setCategories(updated);
    syncToParent(updated);
  };

  const updateCategoryName = (categoryId: string, name: string) => {
    const updated = categories.map((c) => (c.id === categoryId ? { ...c, name } : c));
    setCategories(updated);
    syncToParent(updated);
  };

  const addArticle = (categoryId: string) => {
    const updated = categories.map((c) => {
      if (c.id !== categoryId) return c;
      if (c.items.length >= 10) return c;
      return {
        ...c,
        items: [...c.items, { id: crypto.randomUUID(), name: '', price: '' }],
      };
    });
    setCategories(updated);
    syncToParent(updated);
  };

  /** One-tap example: fills the first empty row of the category, else adds a row (max 10). */
  const addExample = (categoryId: string, name: string, price: number) => {
    const updated = categories.map((c) => {
      if (c.id !== categoryId) return c;
      const emptyIndex = c.items.findIndex((item) => !item.name.trim() && !item.price.trim());
      if (emptyIndex >= 0) {
        return {
          ...c,
          items: c.items.map((item, i) =>
            i === emptyIndex ? { ...item, name, price: String(price) } : item,
          ),
        };
      }
      if (c.items.length >= 10) return c;
      return {
        ...c,
        items: [...c.items, { id: crypto.randomUUID(), name, price: String(price) }],
      };
    });
    setCategories(updated);
    syncToParent(updated);
  };

  const deleteArticle = (categoryId: string, itemId: string) => {
    const updated = categories.map((c) => {
      if (c.id !== categoryId) return c;
      return {
        ...c,
        items: c.items.filter((item) => item.id !== itemId),
      };
    });
    setCategories(updated);
    syncToParent(updated);
  };

  const updateArticle = (
    categoryId: string,
    itemId: string,
    field: 'name' | 'price' | 'imageUrl',
    value: string,
  ) => {
    const updated = categories.map((c) => {
      if (c.id !== categoryId) return c;
      return {
        ...c,
        items: c.items.map((item) => (item.id === itemId ? { ...item, [field]: value } : item)),
      };
    });
    setCategories(updated);
    syncToParent(updated);
  };

  const handleItemPhotoUpload = async (categoryId: string, itemId: string, file: File) => {
    if (file.size > 15 * 1024 * 1024) return;
    setUploadingItemId(itemId);
    try {
      const compressed = await compressImage(file, {
        maxWidth: 512,
        maxHeight: 512,
        quality: 0.8,
        type: 'image/jpeg',
      });
      // Upload via /api/upload, comme LogoCropper. La route derive le tenant de la
      // SESSION et range le fichier sous `<tenant_id>/...`. L'upload direct depuis
      // le navigateur ecrivait a plat, sans dossier tenant: c'est ce qui rendait
      // les photos de plats modifiables et supprimables par n'importe quel autre
      // restaurant (mesure en production le 2026-08-05).
      const formData = new FormData();
      formData.append('file', compressed, 'photo.jpg');
      formData.append('bucket', 'menu-items');
      const res = await fetch(withOnboardingSite('/api/upload'), {
        method: 'POST',
        body: formData,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Upload failed' }));
        throw new Error(err.error || 'Upload failed');
      }
      const { url } = await res.json();
      updateArticle(categoryId, itemId, 'imageUrl', url);
    } catch (err) {
      // Ne PAS retomber sur une URL d'objet local. Un `blob:` enregistre comme
      // imageUrl meurt au rechargement de la page: le restaurateur croit sa
      // photo enregistree, et le plat se retrouve sans image. Le champ reste
      // vide et l'echec est journalise - une photo manquante se voit et se
      // reessaie, une URL morte non.
      logger.error('Upload de la photo du plat échoué', err, { categoryId, itemId });
    } finally {
      setUploadingItemId(null);
    }
  };

  // Every known category label, so a category added from a suggestion is always recognised.
  const allLabels = (Object.keys(KINDS) as KindKey[])
    .filter((k): k is Exclude<KindKey, 'generic'> => k !== 'generic')
    .map((key) => ({ key, name: t(`categorySuggestions.${key}`) }));
  // The examples are FCFA prices: shown for the two FCFA currencies only.
  const showExamples = data.currency === 'XOF' || data.currency === 'XAF';

  return (
    <>
      <StepTitle
        title={t('menuTitleByType', { type: placeTypeOf(data.establishmentType) })}
        subtitle={t('menuSubtitle')}
      />

      <div className="grid gap-4">
        {/* Categories as tabs */}
        {categories.length > 0 && (
          <Tabs value={active?.id} onValueChange={setActiveId}>
            <div className="flex items-center gap-2">
              <TabsList className="h-auto min-w-0 flex-wrap justify-start gap-2 bg-transparent p-0">
                {categories.map((category) => {
                  const selected = category.id === active?.id;
                  return (
                    <div
                      key={category.id}
                      className={cn(
                        'flex min-h-11 items-center rounded-full border',
                        selected && 'border-primary bg-primary text-primary-foreground',
                      )}
                    >
                      <TabsTrigger
                        value={category.id}
                        className="min-h-11 gap-2 rounded-full px-4 data-[state=active]:bg-transparent data-[state=active]:text-primary-foreground"
                      >
                        {category.name.trim() || t('categoryUntitled')}
                        <span className="text-xs tabular-nums opacity-70">
                          {category.items.filter((item) => item.name.trim()).length}
                        </span>
                      </TabsTrigger>
                      {selected && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => requestDeleteCategory(category.id)}
                          className="min-h-11 min-w-11 rounded-full text-primary-foreground hover:bg-primary-foreground/15 hover:text-primary-foreground"
                          aria-label={t('deleteCategory')}
                        >
                          <Ico icon={Cancel01Icon} size={14} />
                        </Button>
                      )}
                    </div>
                  );
                })}
              </TabsList>
              <span className="ml-auto shrink-0 text-xs tabular-nums text-app-text-secondary">
                {categories.length} / 5
              </span>
            </div>

            {/* forceMount: every panel stays in the tree (hidden when inactive) so a field is never lost. */}
            {categories.map((category) => (
              <MenuCategoryPanel
                key={category.id}
                category={category}
                allLabels={allLabels}
                showExamples={showExamples}
                currency={data.currency}
                uploadingItemId={uploadingItemId}
                updateCategoryName={updateCategoryName}
                addArticle={addArticle}
                addExample={addExample}
                updateArticle={updateArticle}
                deleteArticle={deleteArticle}
                handleItemPhotoUpload={handleItemPhotoUpload}
              />
            ))}
          </Tabs>
        )}

        {/* Rubriques proposees. Une suggestion deja utilisee disparait,
            et toutes disparaissent une fois le plafond atteint. */}
        {suggestionsDisponibles.length > 0 && (
          <div className="grid gap-2">
            <p className="text-xs text-app-text-secondary">{t('categorySuggestionsLabel')}</p>
            <div className="flex flex-wrap gap-2">
              {suggestionsDisponibles.map(({ key, name }) => (
                <Button
                  key={key}
                  type="button"
                  variant="outline"
                  onClick={() => addSuggestedCategory(name)}
                  className="h-auto min-h-[44px] rounded-full px-3.5 py-2 text-sm font-medium"
                >
                  <Ico icon={PlusSignIcon} size={14} />
                  {name}
                </Button>
              ))}
            </div>
          </div>
        )}

        {/* Add Category Button */}
        {categories.length < 5 ? (
          <Button
            type="button"
            variant="outline"
            onClick={addCategory}
            className="min-h-11 w-full border-dashed"
          >
            <Ico icon={PlusSignIcon} />
            {t('addCategory')}
          </Button>
        ) : (
          <p className="text-center text-xs text-app-text-secondary">{t('maxCategories')}</p>
        )}

        <p className="text-xs text-app-text-secondary">{t('menuTip')}</p>
      </div>

      <AlertDialog
        open={categoryPendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setCategoryPendingDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('deleteCategoryConfirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('deleteCategoryConfirmDescription')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (categoryPendingDelete) deleteCategory(categoryPendingDelete);
                setCategoryPendingDelete(null);
              }}
              className="bg-[var(--destructive)] text-[var(--destructive-foreground)] hover:bg-[var(--destructive)] hover:opacity-90"
            >
              {t('deleteCategory')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
