// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels, type MemberRights } from '@/lib/permissions';
import DashboardClient from '../DashboardClient';

// Accueil d'un membre qui ne lit PAS les commandes du restaurant (lot 2) :
//   - jamais un bouton vers une page qui le refuse (audits F6, conformite 4) ;
//   - jamais un zero la ou la base refuse (conformite 6) ;
//   - un chef garde ses tickets meme avec "Ses propres ventes".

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

function renderAs(
  postes: MemberRights['postes'],
  overrides: NonNullable<MemberRights['permission_overrides']> = {},
) {
  const member: MemberRights = { postes, permission_overrides: overrides };
  render(
    <PermissionsProvider postes={postes} levels={getEffectiveLevels(member)}>
      <DashboardClient
        tenantId="t1"
        tenantSlug="demo"
        tenantName="Demo"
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

const hrefs = () => screen.queryAllByRole('link').map((a) => a.getAttribute('href'));

afterEach(cleanup);

describe('DashboardClient - membre qui ne lit pas les commandes du restaurant', () => {
  it('serveur : tuile "mes commandes" et renvoi vers Commandes', () => {
    renderAs(['waiter']);
    expect(screen.getByText('myOrdersToday')).toBeInTheDocument();
    expect(hrefs()).toEqual(['/sites/demo/admin/orders']);
  });

  it('chef : tuile des tickets et renvoi vers l ecran cuisine, jamais vers Commandes', () => {
    renderAs(['chef']);
    expect(screen.getByText('kitchenTicketsNow')).toBeInTheDocument();
    expect(hrefs()).toEqual(['/sites/demo/admin/kitchen']);
  });

  it('chef avec "Ses propres ventes" : il garde ses tickets et son ecran, aucun lien vers Commandes (refusee)', () => {
    renderAs(['chef'], { 'reports.own': true });
    expect(screen.getByText('kitchenTicketsNow')).toBeInTheDocument();
    expect(screen.queryByText('myOrdersToday')).toBeNull();
    expect(hrefs()).toEqual(['/sites/demo/admin/kitchen']);
    expect(hrefs()).not.toContain('/sites/demo/admin/orders');
  });

  it('serveur sans reports.own : PAS de tuile a zero (la base refuserait le compte), le renvoi reste', () => {
    renderAs(['waiter'], { 'reports.own': false });
    expect(screen.queryByText('myOrdersToday')).toBeNull();
    expect(screen.queryByText('ordersToday')).toBeNull();
    expect(hrefs()).toEqual(['/sites/demo/admin/orders']);
  });

  it('membre qui n a que "Ses propres ventes" : aucun bouton (ni Commandes ni cuisine ne lui sont ouvertes)', () => {
    renderAs([], { 'reports.own': true });
    expect(hrefs()).toEqual([]);
    expect(screen.getByText('myOrdersToday')).toBeInTheDocument();
  });
});
