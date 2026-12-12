'use client';

import type { ReactNode } from 'react';
import { revalidateMenuCache } from '@/lib/revalidate';
import type { Category } from '@/types/admin.types';
import { ItemFormModal } from './ItemFormModal';
import { useItemForm } from './useItemForm';

interface Params {
  tenantId: string;
  tenantSlug: string;
  categories: Category[];
  onSaved: (categoryId: string) => void;
}

/**
 * Formulaire complet de creation d'article, ouvert depuis une categorie avec
 * celle-ci deja selectionnee. Une seule instance par page: `modal` est rendu
 * une fois, `openFor(categoryId)` l'ouvre. La creation passe par
 * `actionCreateMenuItem` (tenant et droits verifies cote serveur).
 */
export function useAddItemToCategory({ tenantId, tenantSlug, categories, onSaved }: Params): {
  openFor: (categoryId: string) => void;
  modal: ReactNode;
} {
  // ponytail: devises secondaires vides, comme la page Articles (supportedCurrencies=[currency]).
  const form = useItemForm({
    tenantId,
    secondaryCurrencies: [],
    onSaved: (categoryId) => {
      revalidateMenuCache(tenantSlug);
      onSaved(categoryId);
    },
  });
  const modal = (
    <ItemFormModal
      isOpen={form.showModal}
      onClose={() => {
        form.setShowModal(false);
        form.resetForm();
      }}
      editingItem={null}
      categories={categories}
      secondaryCurrencies={[]}
      saving={form.saving}
      onSubmit={form.handleSubmit}
      state={form}
      setters={form}
    />
  );
  return { openFor: (categoryId) => form.openNewModal(categoryId), modal };
}
