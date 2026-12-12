'use client';

import { useMenuDetailState, type MenuDetailClientProps } from './use-menu-detail-state';
import { useMenuDetailActions } from './use-menu-detail-actions';
import { usePermissions } from '@/hooks/usePermissions';
import { useAddItemToCategory } from '@/components/admin/items/useAddItemToCategory';

export type { MenuDetailClientProps };

export function useMenuDetail(props: MenuDetailClientProps) {
  const state = useMenuDetailState(props);
  const actions = useMenuDetailActions(state);
  // Page ouverte a tout `menu.view`, mais chaque enregistrement exige `menu.edit`:
  // sans lui, la carte s'affiche en lecture seule au lieu d'un faux editeur.
  const canEdit = usePermissions().can('menu.edit');
  const { tenantId, tenantSlug, categories, setExpandedCategories, refreshList } = state;
  // Ajout d'un article depuis une categorie: on la deplie pour montrer le nouvel article.
  const addItem = useAddItemToCategory({
    tenantId,
    tenantSlug,
    categories,
    onSaved: (categoryId) => {
      setExpandedCategories((prev) => new Set(prev).add(categoryId));
      refreshList();
    },
  });
  return { ...state, ...actions, canEdit, addItem };
}

export type MenuDetailVM = ReturnType<typeof useMenuDetail>;
