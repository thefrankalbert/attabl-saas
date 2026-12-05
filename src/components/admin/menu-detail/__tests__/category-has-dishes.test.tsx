// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createTranslator } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import { useMenuDetailActions } from '../use-menu-detail-actions';
import type { MenuDetailState } from '../use-menu-detail-state';

// Contre-audit Carte, point 1: la cle categoryHasDishes attend {item}/{items};
// sans eux next-intl rend le nom technique de la cle (FORMATTING_ERROR).
vi.mock('@/hooks/useSegmentTerms', () => ({
  useSegmentTerms: () => ({ item: 'Plat', items: 'Plats' }),
}));
vi.mock('@/app/actions/menus', () => ({ actionUpdateMenu: vi.fn() }));
vi.mock('@/app/actions/categories', () => ({
  actionToggleCategoryActive: vi.fn(),
  actionCreateCategory: vi.fn(),
  actionUpdateCategory: vi.fn(),
  actionDeleteCategory: vi.fn(),
  actionAssignCategoryToMenu: vi.fn(),
}));
vi.mock('@/app/actions/menu-items', () => ({
  actionUpdateMenuItem: vi.fn(),
  actionToggleMenuItemAvailable: vi.fn(),
  actionUpdateMenuItemPrice: vi.fn(),
}));
vi.mock('@/lib/revalidate', () => ({ revalidateMenuCache: vi.fn() }));

describe('handleDeleteCategory', () => {
  it('formate le message avec les termes du metier (pas la cle brute)', () => {
    const tCat = createTranslator({
      locale: 'fr-FR',
      messages: fr,
      namespace: 'categories',
      onError: () => {},
    });
    const toast = vi.fn();
    const state = {
      tenantId: 't1',
      tCat,
      toast,
      items: [{ category_id: 'c1' }, { category_id: 'c1' }],
      setDeleteTarget: vi.fn(),
    } as unknown as MenuDetailState;
    const { result } = renderHook(() => useMenuDetailActions(state));
    result.current.handleDeleteCategory({ id: 'c1', name: 'Entrees' } as never);
    const title = toast.mock.calls[0][0].title as string;
    expect(title).toBe("Cette catégorie contient 2 plats. Retirez d'abord son contenu.");
  });
});
