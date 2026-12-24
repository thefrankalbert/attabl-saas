// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';

// PR B2: pendant la saisie du code, le chargement du Command Center reste en cours
// (squelette). La boite de saisie doit etre rendue DANS cette branche aussi, sinon
// l'ecran reste fige sur le squelette (defaut vu sur le vrai ecran, build de production).

const { t } = vi.hoisted(() => ({ t: (key: string) => key }));
vi.mock('next-intl', () => ({ useTranslations: () => t, useLocale: () => 'fr-FR' }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('next/link', () => ({
  default: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
vi.mock('@/lib/admin-session-storage', () => ({ clearAdminSessionStorage: vi.fn() }));
vi.mock('@/components/shared/CenteredSkeleton', () => ({
  CenteredSkeleton: () => <div data-testid="squelette" />,
}));
vi.mock('@/components/admin/AddRestaurantWizard', () => ({ AddRestaurantWizard: () => null }));
vi.mock('@/components/admin/tenants/TenantsHeader', () => ({ TenantsHeader: () => null }));
vi.mock('@/components/admin/tenants/KpiRow', () => ({ KpiRow: () => null }));
vi.mock('@/components/admin/tenants/ChartAreaInteractive', () => ({
  ChartAreaInteractive: () => null,
}));
vi.mock('@/components/admin/tenants/AlertsCard', () => ({ AlertsCard: () => null }));
vi.mock('@/components/admin/tenants/RecentActivityCard', () => ({
  RecentActivityCard: () => null,
}));
vi.mock('@/components/admin/tenants/TenantsListDialog', () => ({
  TenantsListDialog: () => null,
}));

const donnees = vi.hoisted(() => ({ loading: true }));
vi.mock('../use-command-center-data', () => ({
  useCommandCenterData: () => ({
    loading: donnees.loading,
    locations: [],
    figuresUnavailable: false,
    totals: null,
    chartData: [],
    recentOrders: [],
    alerts: [],
    updatedAt: null,
    truncated: false,
    error: false,
    chartError: false,
    chartTruncated: false,
    isChartLoading: false,
    isRefreshing: false,
    refresh: vi.fn(),
    reverificationDialog: <div data-testid="boite-code" />,
  }),
}));

import TenantsPageClient from '../tenants-page-client';

const PROPS = {
  serverMode: 'superadmin',
  serverUserName: 'Frank',
  serverTenants: [],
  serverTotalLocations: 0,
  serverActiveLocations: 0,
} as const;

describe('TenantsPageClient: boite de saisie du code', () => {
  it('rendue pendant le chargement (squelette), sinon l ecran reste fige', () => {
    donnees.loading = true;
    render(<TenantsPageClient {...PROPS} serverTenants={[]} />);
    expect(screen.getByTestId('squelette')).toBeInTheDocument();
    expect(screen.getByTestId('boite-code')).toBeInTheDocument();
  });

  it('rendue aussi une fois les chiffres charges (temoin)', () => {
    donnees.loading = false;
    render(<TenantsPageClient {...PROPS} serverTenants={[]} />);
    expect(screen.queryByTestId('squelette')).toBeNull();
    expect(screen.getByTestId('boite-code')).toBeInTheDocument();
  });
});
