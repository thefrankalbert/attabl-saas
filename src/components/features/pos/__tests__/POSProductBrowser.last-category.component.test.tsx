// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import type { MenuItem, Category } from '@/types/admin.types';
import POSProductBrowser from '../POSProductBrowser';

// Defaut constate: la barre de categories de la caisse n'atteignait jamais la derniere
// categorie, car sa section est trop courte pour entrer dans la bande du haut (30 %).

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('next/image', () => ({ default: () => null }));
vi.mock('../POSItemCustomizer', () => ({ default: () => null }));
const captured: { filtersProps: { onCategoryClick: (id: string) => void } | null } = {
  filtersProps: null,
};
vi.mock('../POSProductFilters', () => ({
  POSProductFilters: (props: { onCategoryClick: (id: string) => void }) => {
    captured.filtersProps = props;
    return null;
  },
}));

class FakeObserver {
  observe() {}
  disconnect() {}
}
vi.stubGlobal('IntersectionObserver', FakeObserver);

const cats = [
  { id: 'c1', name: 'Entrees', display_order: 1 },
  { id: 'c2', name: 'Plats', display_order: 2 },
  { id: 'c3', name: 'Vins', display_order: 3 },
] as unknown as Category[];
const items = cats.map(
  (c) =>
    ({ id: `i-${c.id}`, name: `Plat ${c.id}`, category_id: c.id, price: 1 }) as unknown as MenuItem,
);

function setScroll(el: HTMLElement, scrollTop: number) {
  Object.defineProperty(el, 'scrollTop', { value: scrollTop, configurable: true });
  Object.defineProperty(el, 'scrollHeight', { value: 1000, configurable: true });
  Object.defineProperty(el, 'clientHeight', { value: 500, configurable: true });
  fireEvent.scroll(el);
}

function mount(setSelectedCategory = vi.fn()) {
  const view = render(
    <POSProductBrowser
      items={items}
      categories={cats}
      cart={[]}
      searchQuery=""
      setSearchQuery={vi.fn()}
      selectedCategory="c1"
      setSelectedCategory={setSelectedCategory}
      onAddToCart={vi.fn()}
      currency={'XOF' as never}
    />,
  );
  const container = view.container.querySelector('.overflow-y-auto') as HTMLElement;
  return { container, setSelectedCategory, view };
}

describe('POSProductBrowser - derniere categorie', () => {
  afterEach(cleanup);

  it('selectionne la derniere categorie quand la liste est defilee tout en bas', () => {
    const { container, setSelectedCategory } = mount();
    setScroll(container, 500);
    expect(setSelectedCategory).toHaveBeenLastCalledWith('c3');
  });

  it('ne force rien tant que la liste n est pas en bas', () => {
    const { container, setSelectedCategory } = mount();
    setScroll(container, 200);
    expect(setSelectedCategory).not.toHaveBeenCalled();
  });

  it('en quittant le bas, rend la main a la section qui croise la bande du haut', () => {
    const { container, setSelectedCategory, view } = mount();
    setScroll(container, 500);
    const sections = Array.from(view.container.querySelectorAll('section'));
    // Positions: la section "Plats" croise la bande (top <= 30 % de 500), "Vins" est plus bas.
    const tops = [-300, 20, 400];
    sections.forEach((s, i) =>
      vi.spyOn(s, 'getBoundingClientRect').mockReturnValue({ top: tops[i] } as DOMRect),
    );
    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({ top: 0 } as DOMRect);
    setScroll(container, 300);
    expect(setSelectedCategory).toHaveBeenLastCalledWith('c2');
  });

  it('apres un clic sur une pastille, le bas atteint par ce defilement ne reprend pas la main', () => {
    vi.useFakeTimers();
    const { container, setSelectedCategory, view } = mount();
    const section = view.container.querySelector('section') as HTMLElement;
    section.scrollIntoView = vi.fn();
    captured.filtersProps!.onCategoryClick('c1');
    vi.advanceTimersByTime(1000);
    vi.useRealTimers();
    setSelectedCategory.mockClear();
    setScroll(container, 500);
    expect(setSelectedCategory).not.toHaveBeenCalled();
    // des que l'utilisateur defile (molette), le bas redevient la derniere categorie
    fireEvent.wheel(container);
    setScroll(container, 500);
    expect(setSelectedCategory).toHaveBeenLastCalledWith('c3');
  });

  it('un defilement au clavier (PageDown) leve aussi le verrou du clic', () => {
    vi.useFakeTimers();
    const { container, setSelectedCategory, view } = mount();
    (view.container.querySelector('section') as HTMLElement).scrollIntoView = vi.fn();
    captured.filtersProps!.onCategoryClick('c1');
    vi.advanceTimersByTime(1000);
    vi.useRealTimers();
    setSelectedCategory.mockClear();
    fireEvent.keyDown(container, { key: 'PageDown' });
    setScroll(container, 500);
    expect(setSelectedCategory).toHaveBeenLastCalledWith('c3');
  });
});
