// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels, type MemberRights } from '@/lib/permissions';
import AdvancedReportsClient from '../AdvancedReportsClient';

// Lot 2 (S3) : la valeur des pertes est un COUT matiere. Sans `reports.money`,
// elle est montree a qui a `inventory.view`, et cachee sinon. Les blocs de
// VENTE restent reserves a `reports.money`.

const lossesProps = vi.hoisted(() => [] as Array<{ withCosts?: boolean }>);
const mounted = vi.hoisted(() => [] as string[]);

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/components/admin/AdminPageHeader', () => ({ default: () => null }));
vi.mock('@/components/admin/reports/PeriodPills', () => ({ PeriodPills: () => null }));
vi.mock('@/hooks/useSessionState', () => ({
  useSessionState: <T,>(_key: string, initial: T) => [initial, vi.fn()],
}));
vi.mock('@/hooks/queries/useAdvancedReports', () => ({
  useAdvancedReports: () => ({
    data: { margins: [], heatmap: [], methods: [], losses: [] },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
}));
vi.mock('../StockLossesCard', () => ({
  StockLossesCard: (props: { withCosts?: boolean }) => {
    lossesProps.push(props);
    return null;
  },
}));
vi.mock('../DishMarginsCard', () => ({ DishMarginsCard: () => null }));
vi.mock('../PeriodComparisonCard', () => ({
  PeriodComparisonCard: () => {
    mounted.push('comparison');
    return null;
  },
}));
vi.mock('../SalesHeatmapCard', () => ({
  SalesHeatmapCard: () => {
    mounted.push('heatmap');
    return null;
  },
}));
vi.mock('../PaymentMethodsCard', () => ({
  PaymentMethodsCard: () => {
    mounted.push('methods');
    return null;
  },
}));

async function renderAs(overrides: NonNullable<MemberRights['permission_overrides']>) {
  const member: MemberRights = { postes: ['chef'], permission_overrides: overrides };
  render(
    <PermissionsProvider postes={member.postes} levels={getEffectiveLevels(member)}>
      <AdvancedReportsClient tenantId="t1" timezone="Africa/Douala" />
    </PermissionsProvider>,
  );
  await waitFor(() => expect(lossesProps.length).toBeGreaterThan(0));
  return lossesProps[lossesProps.length - 1];
}

beforeEach(() => {
  lossesProps.length = 0;
  mounted.length = 0;
});
afterEach(cleanup);

describe('AdvancedReportsClient - cout des pertes', () => {
  it('chef (inventory.view, sans reports.money) : le cout des pertes est montre, aucun bloc de vente', async () => {
    expect((await renderAs({})).withCosts).toBe(true);
    expect(mounted).toEqual([]);
  });

  it('chef prive de inventory.view : le cout des pertes est cache', async () => {
    expect((await renderAs({ 'inventory.view': false })).withCosts).toBe(false);
  });

  it('temoin : avec reports.money, tout est monte et la carte des pertes garde ses couts', async () => {
    const props = await renderAs({ 'reports.money': true });
    expect(props.withCosts).toBeUndefined();
    expect([...new Set(mounted)].sort()).toEqual(['comparison', 'heatmap', 'methods']);
  });
});
