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
vi.mock('@/components/admin/tenants/v2/CommandCenterShell', () => ({
  CommandCenterShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/admin/AddRestaurantWizard', () => ({ AddRestaurantWizard: () => null }));
vi.mock('@/components/admin/tenants/v2/TopbarMinimal', () => ({ TopbarMinimal: () => null }));
vi.mock('@/components/admin/tenants/v2/Hero', () => ({ Hero: () => null }));
vi.mock('@/components/admin/tenants/v2/MicroRow', () => ({ MicroRow: () => null }));
vi.mock('@/components/admin/tenants/v2/ChartPanelMinimal', () => ({
  ChartPanelMinimal: () => null,
}));
vi.mock('@/components/admin/tenants/v2/AlertsPanel', () => ({ AlertsPanel: () => null }));
vi.mock('@/components/admin/tenants/v2/EstablishmentsList', () => ({
  EstablishmentsList: () => null,
}));
vi.mock('@/components/admin/tenants/v2/EstablishmentCard', () => ({
  EstablishmentCard: () => null,
}));
vi.mock('@/components/admin/tenants/v2/FirstSteps', () => ({ FirstSteps: () => null }));
vi.mock('@/components/admin/tenants/v2/FluxList', () => ({ FluxList: () => null }));
vi.mock('@/components/admin/tenants/v2/TenantsListDialog', () => ({
  TenantsListDialog: () => null,
}));

const donnees = vi.hoisted(() => ({ loading: true }));
vi.mock('../use-command-center-data', () => ({
  useCommandCenterData: () => ({
    loading: donnees.loading,
    locations: [],
    globals: {
      total_locations: 0,
      active_locations: 0,
      revenue_today: 0,
      revenue_yesterday: 0,
      orders_today: 0,
      orders_yesterday: 0,
      alerts_count: 0,
    },
    chartData: [],
    recentOrders: [],
    alerts: [],
    error: false,
    isChartLoading: false,
    isRefreshing: false,
    refresh: vi.fn(),
    reverificationDialog: <div data-testid="boite-code" />,
  }),
}));

import TenantsPageClient from '../tenants-page-client';

describe('TenantsPageClient: boite de saisie du code', () => {
  it('rendue pendant le chargement (squelette), sinon l ecran reste fige', () => {
    donnees.loading = true;
    render(<TenantsPageClient serverMode="superadmin" isSuperAdmin serverUserName="Frank" />);
    expect(screen.getByTestId('squelette')).toBeInTheDocument();
    expect(screen.getByTestId('boite-code')).toBeInTheDocument();
  });

  it('rendue aussi une fois les chiffres charges (temoin)', () => {
    donnees.loading = false;
    render(<TenantsPageClient serverMode="superadmin" isSuperAdmin serverUserName="Frank" />);
    expect(screen.queryByTestId('squelette')).toBeNull();
    expect(screen.getByTestId('boite-code')).toBeInTheDocument();
  });
});
