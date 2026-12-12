// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, act, waitFor } from '@testing-library/react';
import type { DragEndEvent } from '@dnd-kit/core';
import type { Category } from '@/types/admin.types';

const h = vi.hoisted(() => ({
  onDragEnd: null as null | ((e: DragEndEvent) => Promise<void>),
  reorder: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: h.refresh }),
  usePathname: () => '/sites/demo/admin/categories',
}));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ setQueryData: vi.fn(), invalidateQueries: vi.fn() }),
}));
vi.mock('@/hooks/queries', () => ({ useCategories: () => ({ data: [], isLoading: false }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/revalidate', () => ({ revalidateMenuCache: vi.fn() }));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ can: () => true }) }));
vi.mock('@/hooks/useItemTermParams', () => ({ useItemTermParams: () => ({}) }));
vi.mock('@/app/actions/categories', () => ({
  actionDeleteCategory: vi.fn(),
  actionReorderCategories: h.reorder,
}));
vi.mock('@/components/admin/RoleGuard', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/admin/AdminPageHeader', () => ({ default: () => null }));
vi.mock('@/components/admin/shared/AdminEmptyState', () => ({ AdminEmptyState: () => null }));
vi.mock('@/components/admin/ListPagination', () => ({ ListPagination: () => null }));
vi.mock('@/components/admin/categories/CategoryDragPreview', () => ({
  CategoryDragPreview: () => null,
}));
vi.mock('@/components/admin/categories/CategoryFormModal', () => ({
  CategoryFormModal: () => null,
}));
vi.mock('@/components/admin/categories/CategoryDeleteDialog', () => ({
  CategoryDeleteDialog: () => null,
}));
vi.mock('@/components/admin/categories/useCategoryForm', () => ({
  useCategoryForm: () => ({}),
}));
vi.mock('@/components/admin/items/useAddItemToCategory', () => ({
  useAddItemToCategory: () => ({ openFor: vi.fn() }),
}));
vi.mock('@/components/admin/categories/CategorySortableRow', () => ({
  SortableRow: ({ cat }: { cat: Category }) => <div data-testid="row">{cat.name}</div>,
}));
// DndContext capture son onDragEnd: le test simule les glisser-deposer.
vi.mock('@dnd-kit/core', () => ({
  DndContext: ({
    children,
    onDragEnd,
  }: {
    children: React.ReactNode;
    onDragEnd: (e: DragEndEvent) => Promise<void>;
  }) => {
    h.onDragEnd = onDragEnd;
    return <>{children}</>;
  },
  DragOverlay: () => null,
  KeyboardSensor: class {},
  PointerSensor: class {},
  closestCenter: vi.fn(),
  useSensor: vi.fn(),
  useSensors: vi.fn(() => []),
}));
vi.mock('@dnd-kit/sortable', async (orig) => {
  const real = await orig<typeof import('@dnd-kit/sortable')>();
  return {
    ...real,
    SortableContext: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  };
});

import CategoriesClient from '@/components/admin/CategoriesClient';

const cat = (id: string, name: string, display_order: number) =>
  ({ id, name, display_order, items_count: 0 }) as unknown as Category;

// Ordre de la base: positions 1 a 4, comme la demo.
const INITIAL = [cat('a', 'A', 1), cat('b', 'B', 2), cat('c', 'C', 3), cat('d', 'D', 4)];

function drag(activeId: string, overId: string) {
  return act(async () => {
    await h.onDragEnd!({
      active: { id: activeId },
      over: { id: overId },
    } as unknown as DragEndEvent);
  });
}
const names = () => screen.getAllByTestId('row').map((r) => r.textContent);

function mount() {
  return render(
    <CategoriesClient
      tenantId="t1"
      tenantSlug="demo"
      initialCategories={INITIAL}
      allCategories={INITIAL}
      menus={[]}
      serverListPagination={{ page: 1, pageSize: 25, total: 4 }}
    />,
  );
}

describe('CategoriesClient reordonnancement (liste paginee cote serveur)', () => {
  beforeEach(() => {
    h.reorder.mockReset().mockResolvedValue({ success: true });
    h.refresh.mockReset();
  });
  afterEach(cleanup);

  it('met l ecran a jour apres un deplacement reussi', async () => {
    mount();
    await drag('d', 'a');
    expect(names()).toEqual(['D', 'A', 'B', 'C']);
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
  });

  it('un second deplacement part de l ordre deja applique, meme convention d index', async () => {
    mount();
    await drag('d', 'a'); // D A B C
    await drag('c', 'a'); // C passe a la place de A: D C A B
    expect(h.reorder).toHaveBeenCalledTimes(2);
    const first = h.reorder.mock.calls[0][1];
    const second = h.reorder.mock.calls[1][1];
    // Toute la liste est renumerotee a partir de la plus petite valeur (1), sans trou ni doublon.
    expect(first).toEqual([
      { id: 'd', display_order: 1 },
      { id: 'a', display_order: 2 },
      { id: 'b', display_order: 3 },
      { id: 'c', display_order: 4 },
    ]);
    expect(second).toEqual([
      { id: 'd', display_order: 1 },
      { id: 'c', display_order: 2 },
      { id: 'a', display_order: 3 },
      { id: 'b', display_order: 4 },
    ]);
    expect(names()).toEqual(['D', 'C', 'A', 'B']);
  });

  it('revient a l ordre precedent si l enregistrement echoue', async () => {
    h.reorder.mockResolvedValue({ error: 'boom' });
    mount();
    await drag('d', 'a');
    expect(names()).toEqual(['A', 'B', 'C', 'D']);
    expect(h.refresh).not.toHaveBeenCalled();
  });

  it('un rafraichissement perime (arrive apres un 2e glisser) ne fait pas reculer l ecran', async () => {
    const view = mount();
    await drag('d', 'a'); // D A B C
    await drag('c', 'a'); // D C A B
    const byIds = (ids: string[]) => ids.map((id) => INITIAL.find((c) => c.id === id)!);
    const rerender = (list: Category[]) =>
      view.rerender(
        <CategoriesClient
          tenantId="t1"
          tenantSlug="demo"
          initialCategories={list}
          allCategories={INITIAL}
          menus={[]}
          serverListPagination={{ page: 1, pageSize: 25, total: 4 }}
        />,
      );
    // reponse du 1er rafraichissement: ordre apres le 1er glisser seulement
    rerender(byIds(['d', 'a', 'b', 'c']));
    expect(names()).toEqual(['D', 'C', 'A', 'B']);
    // reponse du 2e rafraichissement: le serveur a rattrape l ecran
    rerender(byIds(['d', 'c', 'a', 'b']));
    expect(names()).toEqual(['D', 'C', 'A', 'B']);
    // ensuite l ecran suit de nouveau le serveur
    rerender(byIds(['a', 'b', 'c', 'd']));
    expect(names()).toEqual(['A', 'B', 'C', 'D']);
  });

  it('un reordonnancement par un autre admin n est pas masque (un seul rafraichissement en vol)', async () => {
    const view = mount();
    await drag('d', 'a'); // D A B C
    const byIds = (ids: string[]) => ids.map((id) => INITIAL.find((c) => c.id === id)!);
    // l'autre admin a aussi deplace: le serveur renvoie un autre ordre, avec les memes categories
    view.rerender(
      <CategoriesClient
        tenantId="t1"
        tenantSlug="demo"
        initialCategories={byIds(['b', 'a', 'd', 'c'])}
        allCategories={INITIAL}
        menus={[]}
        serverListPagination={{ page: 1, pageSize: 25, total: 4 }}
      />,
    );
    expect(names()).toEqual(['B', 'A', 'D', 'C']);
  });
});
