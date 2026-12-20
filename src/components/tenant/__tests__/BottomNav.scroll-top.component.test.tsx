// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ClientBottomNav } from '../client/BottomNav';

let mockPath = '/';
vi.mock('next/navigation', () => ({ usePathname: () => mockPath }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/contexts/CartContext', () => ({ useCartData: () => ({ totalItems: 0 }) }));
vi.mock('@/contexts/TenantContext', () => ({ useTenant: () => ({ orderingPaused: false }) }));
vi.mock('@/hooks/useRipple', () => ({ useRipple: () => () => undefined }));

const scrollTo = vi.fn();

function visit(pathname: string) {
  mockPath = pathname;
  window.history.pushState({}, '', pathname);
}

beforeEach(() => {
  const main = document.createElement('main');
  main.id = 'main-content';
  main.scrollTo = scrollTo as unknown as typeof main.scrollTo;
  document.body.appendChild(main);
});

afterEach(() => {
  document.body.innerHTML = '';
  scrollTo.mockClear();
  visit('/');
});

describe('ClientBottomNav: onglet deja ouvert', () => {
  it('forme courte (hote du restaurant): remonte en haut, sans navigation', () => {
    visit('/menu');
    render(<ClientBottomNav slug="chez-awa" />);
    const tab = screen.getByRole('link', { name: 'menu' });
    expect(tab).toHaveAttribute('href', '/menu');
    expect(fireEvent.click(tab)).toBe(false);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });

  it('forme longue (domaine principal): remonte aussi en haut', () => {
    visit('/sites/chez-awa/menu');
    render(<ClientBottomNav slug="chez-awa" />);
    const tab = screen.getByRole('link', { name: 'menu' });
    expect(tab).toHaveAttribute('href', '/sites/chez-awa/menu');
    expect(fireEvent.click(tab)).toBe(false);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });

  it('temoin negatif: un autre onglet navigue normalement', () => {
    visit('/menu');
    render(<ClientBottomNav slug="chez-awa" />);
    expect(fireEvent.click(screen.getByRole('link', { name: 'cart' }))).toBe(true);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
