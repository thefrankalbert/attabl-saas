// @vitest-environment happy-dom
// Porte le test de panne de #742: pendant une panne, aucun panneau n'affirme
// "rien a signaler" ni n'affiche un zero invente. Ajoute gel et devises mixtes.
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { LocationStat, Tenant } from '@/types/command-center.types';
import { AlertsCard } from '../AlertsCard';
import { EstablishmentCard } from '../EstablishmentCard';
import { KpiRow } from '../KpiRow';
import { RecentActivityCard } from '../RecentActivityCard';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'fr-FR',
}));

const TENANT: Tenant = {
  id: 't',
  slug: 'resto',
  name: 'Resto',
  subscription_status: 'active',
  subscription_plan: 'pro',
  is_active: true,
  currency: 'XOF',
};
const actions = { onOpen: vi.fn(), onMenu: vi.fn(), onQr: vi.fn(), onSubscription: vi.fn() };

function card(tenant: Partial<Tenant>, over: Partial<LocationStat> = {}) {
  const location: LocationStat = {
    tenant: { ...TENANT, ...tenant },
    revenue: 0,
    revenue_yesterday: 0,
    orders: 0,
    orders_yesterday: 0,
    pending: 0,
    ...over,
  };
  return render(
    <EstablishmentCard location={location} showFigures mixedCurrencies={false} {...actions} />,
  );
}

describe('panne de lecture', () => {
  it('les alertes et l activite disent "indisponible", jamais "rien"', () => {
    render(
      <>
        <AlertsCard alerts={[]} unavailable />
        <RecentActivityCard
          orders={[]}
          unavailable
          stale
          updatedAt={null}
          multiTenant={false}
          mixedCurrencies={false}
        />
      </>,
    );
    expect(screen.getAllByText('unavailable')).toHaveLength(2);
    expect(screen.queryByText('empty')).toBeNull();
  });

  it('les chiffres sont des tirets, pas des zeros', () => {
    render(<KpiRow totals={null} currency="XOF" online={1} total={1} />);
    expect(screen.getAllByText('-')).toHaveLength(3);
    expect(screen.queryByText('0')).toBeNull();
  });

  it('la carte ne dit pas "pas de ventes" et reste ouvrable', () => {
    card({}, { figures_unavailable: true });
    expect(screen.getByText('unavailable')).toBeInTheDocument();
    expect(screen.queryByText('noSales')).toBeNull();
    expect(screen.getByRole('button', { name: /open/ })).toBeEnabled();
  });

  it('apres un succes, l activite ne se dit plus "en direct"', () => {
    render(
      <RecentActivityCard
        orders={[]}
        unavailable={false}
        stale
        updatedAt={new Date()}
        multiTenant={false}
        mixedCurrencies={false}
      />,
    );
    expect(screen.getByText('stale')).toBeInTheDocument();
    expect(screen.queryByText('live')).toBeNull();
  });
});

describe('restaurant gele', () => {
  it('abonnement a la place d Ouvrir, QR coupe, menu coupe apres la grace', () => {
    card({ subscription_status: 'frozen', is_active: false, menu_open: false });
    expect(screen.getByRole('button', { name: /subscription/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'qr' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'viewMenu' })).toBeDisabled();
  });

  it('pendant la grace de 7 jours, "Voir le menu" reste actif', () => {
    card({ subscription_status: 'frozen', is_active: false, menu_open: true });
    expect(screen.getByRole('button', { name: 'viewMenu' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'qr' })).toBeDisabled();
  });
});

describe('devises differentes', () => {
  it('aucun total d argent', () => {
    render(
      <KpiRow
        totals={{
          revenue: 900,
          revenue_yesterday: 0,
          orders: 2,
          orders_yesterday: 0,
          basket: null,
          basket_yesterday: null,
          had_activity: true,
        }}
        currency={null}
        online={2}
        total={2}
      />,
    );
    expect(screen.queryByText('900')).toBeNull();
    expect(screen.getAllByText('mixed')).toHaveLength(2);
  });
});
