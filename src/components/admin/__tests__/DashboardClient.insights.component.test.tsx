// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels, type MemberRights } from '@/lib/permissions';
import DashboardClient from '../DashboardClient';

// Les syntheses (ventes par categorie, plats les plus commandes) ne sont montees
// que pour qui lit l'argent. Un caissier n'en voit ni la carte ni le moindre appel.

const insights = vi.hoisted(() => ({
  state: { isPending: false, isError: false, data: undefined as unknown },
  calls: [] as unknown[],
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'fr-FR',
}));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('next/dynamic', () => ({ default: () => () => null }));
vi.mock('@/hooks/useMinuteClock', () => ({ useMinuteClock: () => null }));
vi.mock('@/hooks/useDashboardData', () => ({
  useDashboardData: () => ({
    stats: { ordersToday: 0, revenueToday: 0, avgTicketToday: 0, activeItems: 3, activeCards: 1 },
    recentOrders: [],
    recentOrdersTotal: 0,
    loading: false,
    handleStatusChange: vi.fn(),
  }),
}));
vi.mock('@/hooks/queries/useDashboardInsights', () => ({
  useDashboardInsights: (params: unknown) => {
    insights.calls.push(params);
    return insights.state;
  },
}));
// OrdersTable a ses propres tests: on ne rend ici que la mise en page de l'accueil.
vi.mock('../dashboard/OrdersTable', () => ({ OrdersTable: () => <div>orders-table</div> }));

function renderAs(postes: MemberRights['postes'], reportsAvailable = true) {
  render(
    <PermissionsProvider postes={postes} levels={getEffectiveLevels({ postes })}>
      <DashboardClient
        tenantId="t1"
        tenantSlug="demo"
        tenantName="Demo"
        establishmentType="restaurant"
        reportsAvailable={reportsAvailable}
        initialStats={{
          ordersToday: 0,
          revenueToday: 0,
          avgTicketToday: 0,
          activeItems: 3,
          activeCards: 1,
        }}
        initialRecentOrders={[]}
      />
    </PermissionsProvider>,
  );
}

afterEach(() => {
  cleanup();
  insights.calls.length = 0;
  insights.state = { isPending: false, isError: false, data: undefined };
});

const okData = {
  categories: {
    status: 'ok',
    data: [{ key: 'cat-0', name: 'Plats', value: 1000, percent: 100, fill: 'red' }],
  },
  topDishes: {
    status: 'ok',
    data: [{ id: 'd1', name: 'Filet de capitaine', imageUrl: null, quantity: 23, revenue: 5000 }],
  },
};

describe('DashboardClient: syntheses', () => {
  it('proprietaire: voit les deux sections et la requete demande les deux', () => {
    insights.state = { isPending: false, isError: false, data: okData };
    renderAs(['owner']);
    expect(screen.getByText('categoryTitle')).toBeInTheDocument();
    expect(screen.getByText('food.topItemsTitle')).toBeInTheDocument();
    expect(screen.getByText('Filet de capitaine')).toBeInTheDocument();
    expect(insights.calls[0]).toMatchObject({ wantCategories: true, wantTopDishes: true });
  });

  it('caissier (pas de reports.money): aucune section, aucun appel de synthese', () => {
    renderAs(['cashier']);
    expect(screen.queryByText('categoryTitle')).toBeNull();
    expect(screen.queryByText('food.topItemsTitle')).toBeNull();
    expect(insights.calls).toEqual([]);
  });

  it('plan sans rapports: etat verrouille, aucune lecture (decide par le plan, pas par une erreur)', () => {
    renderAs(['owner'], false);
    expect(screen.getAllByText('insightsLocked').length).toBeGreaterThan(0);
    expect(insights.calls[0]).toMatchObject({ wantCategories: false, wantTopDishes: false });
  });

  it('droit refuse par la base (forbidden) sur un plan Pro: la carte est cachee', () => {
    insights.state = {
      isPending: false,
      isError: false,
      data: { categories: { status: 'forbidden' }, topDishes: { status: 'forbidden' } },
    };
    renderAs(['owner']);
    expect(screen.queryByText('categoryTitle')).toBeNull();
    expect(screen.queryByText('food.topItemsTitle')).toBeNull();
    expect(screen.queryByText('insightsLocked')).toBeNull();
  });

  it('erreur de lecture (unavailable): le texte d erreur, pas de carte vide', () => {
    insights.state = {
      isPending: false,
      isError: false,
      data: { categories: { status: 'unavailable' }, topDishes: { status: 'unavailable' } },
    };
    renderAs(['owner']);
    expect(screen.getAllByText('insightsError')).toHaveLength(2);
  });
});
