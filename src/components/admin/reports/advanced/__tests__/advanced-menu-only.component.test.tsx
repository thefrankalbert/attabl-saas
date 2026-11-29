// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import { DishMarginsCard } from '../DishMarginsCard';
import { StockLossesCard } from '../StockLossesCard';
import type { DishMargin, LossRow } from '@/hooks/queries/useAdvancedReports';

vi.mock('@/hooks/useDevice', () => ({
  useDevice: () => ({ isMobile: false, isTablet: false, isDesktop: true }),
}));

// Le tableau (>= 1280 px) ou les cartes (en dessous) : le test regle la media query.
function setBelowXl(below: boolean): void {
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        matches: below,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
      }) as unknown as MediaQueryList,
  );
}

beforeEach(() => setBelowXl(false));
afterEach(() => vi.unstubAllGlobals());

// Lot 2, decision 6 : sans `reports.money`, la carte montre des quantites et
// des pourcentages calcules par la base, jamais un montant ni un total.

const fmt = (v: number) => `${v} FCFA`;
const wrap = (ui: React.ReactElement) => (
  <NextIntlClientProvider locale="fr-FR" messages={messages}>
    {ui}
  </NextIntlClientProvider>
);

const MARGINS: DishMargin[] = [
  {
    itemId: 'a',
    name: 'Poulet braise',
    quantity: 3,
    revenue: 15000,
    hasRecipe: true,
    costComplete: true,
    unitCost: 1310,
    foodCostPct: 26.2,
    marginPct: 73.8,
  },
];
const MARGINS_MENU: DishMargin[] = [{ ...MARGINS[0], revenue: 0, unitCost: null }];

const LOSSES: LossRow[] = [
  {
    ingredientId: 'i',
    name: 'Poulet cru',
    unit: 'kg',
    quantity: 2,
    costValue: 5000,
    movements: 2,
    mainReason: null,
    costComplete: true,
  },
];

describe('DishMarginsCard - withMoney', () => {
  afterEach(cleanup);

  it('withMoney faux : quantite, cout matiere en % et marge en %, aucun montant ni total', () => {
    render(
      wrap(<DishMarginsCard rows={MARGINS_MENU} currency="XAF" fmt={fmt} withMoney={false} />),
    );
    expect(screen.getByText('Poulet braise')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('Coût matière en %', { selector: 'th, th *' })).toBeInTheDocument();
    expect(screen.getByText('Marge en %', { selector: 'th, th *' })).toBeInTheDocument();
    expect(screen.getByText('26.2%')).toBeInTheDocument();
    expect(screen.getByText('73.8%')).toBeInTheDocument();
    expect(screen.queryByText('Ventes', { selector: 'th, th *' })).toBeNull();
    expect(screen.queryByText('Coût matière', { selector: 'th, th *' })).toBeNull();
    expect(screen.queryByText('Marge', { selector: 'th, th *' })).toBeNull();
    expect(screen.queryByText(/FCFA/)).toBeNull();
    expect(screen.queryByText(/Marge : /)).toBeNull();
  });

  it('temoin, avec montants : ventes, cout, marge et ligne de total sont la', () => {
    render(wrap(<DishMarginsCard rows={MARGINS} currency="XAF" fmt={fmt} />));
    expect(screen.getByText('Ventes', { selector: 'th, th *' })).toBeInTheDocument();
    expect(screen.getByText('Marge', { selector: 'th, th *' })).toBeInTheDocument();
    expect(screen.queryByText('Coût matière en %', { selector: 'th, th *' })).toBeNull();
    expect(screen.getByText('15000 FCFA')).toBeInTheDocument();
    expect(screen.getByText(/Marge : .* sur .* % des ventes/)).toBeInTheDocument();
  });
});

describe('DishMarginsCard - cartes (tablette et telephone)', () => {
  afterEach(cleanup);

  it('withMoney faux : la carte porte les pourcentages et aucun montant', () => {
    setBelowXl(true);
    render(
      wrap(<DishMarginsCard rows={MARGINS_MENU} currency="XAF" fmt={fmt} withMoney={false} />),
    );
    expect(screen.getByTestId('responsive-cards')).toBeInTheDocument();
    expect(screen.getByText('26.2%')).toBeInTheDocument();
    expect(screen.getByText('73.8%')).toBeInTheDocument();
    expect(screen.queryByText(/FCFA/)).toBeNull();
  });

  it('temoin, avec montants : la carte porte les montants', () => {
    setBelowXl(true);
    render(wrap(<DishMarginsCard rows={MARGINS} currency="XAF" fmt={fmt} />));
    expect(screen.getByText('15000 FCFA')).toBeInTheDocument();
  });
});

describe('StockLossesCard - withCosts', () => {
  afterEach(cleanup);

  it('withCosts faux (ni inventory.view ni reports.money) : la quantite perdue est la, aucune valeur ni total', () => {
    render(wrap(<StockLossesCard rows={LOSSES} currency="XAF" fmt={fmt} withCosts={false} />));
    expect(screen.getByText('Poulet cru')).toBeInTheDocument();
    expect(screen.getByText('Quantité perdue', { selector: 'th, th *' })).toBeInTheDocument();
    expect(screen.queryByText('Valeur', { selector: 'th, th *' })).toBeNull();
    expect(screen.queryByText(/FCFA/)).toBeNull();
    expect(screen.queryByText(/Total perdu/)).toBeNull();
  });

  it('temoin, avec les couts (inventory.view) : la valeur et le total perdu sont la', () => {
    render(wrap(<StockLossesCard rows={LOSSES} currency="XAF" fmt={fmt} />));
    expect(screen.getByText('Valeur', { selector: 'th, th *' })).toBeInTheDocument();
    expect(screen.getAllByText('5000 FCFA').length).toBeGreaterThan(0);
    expect(screen.getByText(/Total perdu/)).toBeInTheDocument();
  });
});
