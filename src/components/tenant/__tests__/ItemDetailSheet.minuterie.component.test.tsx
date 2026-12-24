// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import { MotionGlobalConfig } from 'framer-motion';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TenantProvider } from '@/contexts/TenantContext';
import ItemDetailSheet from '@/components/tenant/ItemDetailSheet';
import type { MenuItem } from '@/types/admin.types';

// La fiche se ferme 400 ms apres l'ajout au panier. Ce minuteur doit etre
// annule au demontage (sinon il tire apres la fin d'un test, ou sur un
// composant disparu).

const addToCart = vi.hoisted(() => vi.fn());

beforeAll(() => {
  // happy-dom ne marque pas comme geree la promesse `finished` rejetee par
  // Animation.cancel() (la spec Web Animations l'exige, les navigateurs le
  // font). Sans animation, framer-motion ne cree aucune animation WAAPI a
  // annuler. Ces tests ne verifient pas les animations.
  MotionGlobalConfig.skipAnimations = true;
});
afterAll(() => {
  MotionGlobalConfig.skipAnimations = false;
});

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock('next/image', () => ({ default: () => null }));
vi.mock('@/contexts/CartContext', () => ({
  useCart: () => ({ addToCart }),
}));
vi.mock('@/contexts/CurrencyContext', () => ({
  useDisplayCurrency: () => ({
    formatDisplayPrice: (n: number) => String(n),
    resolveAndFormatPrice: (n: number) => String(n),
  }),
}));

const item = {
  id: 'item-1',
  name: 'Brochettes',
  price: 3000,
  is_available: true,
  options: [],
  price_variants: [],
  modifiers: [],
} as unknown as MenuItem;

function renderSheet(onClose: () => void) {
  return render(
    <TenantProvider slug="resto" tenantId="t1" tenant={null} orderingPaused={false}>
      <ItemDetailSheet item={item} isOpen onClose={onClose} restaurantId="t1" />
    </TenantProvider>,
  );
}

describe('ItemDetailSheet, minuteur de fermeture apres ajout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    addToCart.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('temoin positif: ferme la fiche 400 ms apres l ajout', () => {
    const onClose = vi.fn();
    renderSheet(onClose);
    fireEvent.click(screen.getByText('addToCart').closest('button')!);
    expect(addToCart).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(399);
    expect(onClose).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('temoin negatif: le minuteur est annule au demontage', () => {
    const onClose = vi.fn();
    const { unmount } = renderSheet(onClose);
    fireEvent.click(screen.getByText('addToCart').closest('button')!);
    const avant = vi.getTimerCount();
    expect(avant).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBeLessThan(avant);
    vi.advanceTimersByTime(1000);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('ItemDetailSheet, plat epuise pendant que la fiche est ouverte', () => {
  const sheet = (isSoldOut: boolean) => (
    <TenantProvider slug="resto" tenantId="t1" tenant={null} orderingPaused={false}>
      <ItemDetailSheet
        item={item}
        isOpen
        onClose={vi.fn()}
        restaurantId="t1"
        isSoldOut={isSoldOut}
      />
    </TenantProvider>
  );

  it('bloque l ajout, puis garde la quantite choisie si le plat revient', () => {
    addToCart.mockReset();
    const { rerender } = render(sheet(false));
    fireEvent.click(screen.getByLabelText('ariaIncrease'));

    rerender(sheet(true));
    const bouton = screen.getByText('unavailable').closest('button')!;
    expect(bouton).toBeDisabled();
    fireEvent.click(bouton);
    expect(addToCart).not.toHaveBeenCalled();

    rerender(sheet(false));
    fireEvent.click(screen.getByText('addToCart').closest('button')!);
    expect(addToCart).toHaveBeenCalledWith(expect.objectContaining({ quantity: 2 }), 't1');
  });
});
