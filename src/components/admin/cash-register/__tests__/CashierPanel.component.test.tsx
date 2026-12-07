// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import CashierPanel from '../CashierPanel';

const state = vi.hoisted(() => ({ openedByName: null as string | null }));

vi.mock('@/hooks/queries/useCashRegister', () => ({
  cashKeys: { all: (id: string) => ['cash', id] },
  useMyCash: () => ({
    data: {
      defaultFloat: 0,
      session: {
        id: 's-1',
        status: 'open',
        openedAt: '2026-12-04T08:00:00Z',
        openedByName: state.openedByName,
        openingFloat: 0,
        counted: false,
      },
    },
    isLoading: false,
    error: null,
  }),
}));
vi.mock('@/hooks/useNetworkStatus', () => ({ useNetworkStatus: () => ({ isOnline: true }) }));
vi.mock('@/hooks/useOrderOutbox', () => ({ useOrderOutbox: () => ({ pending: 0 }) }));
vi.mock('@/app/actions/cash-session', () => ({
  actionDeclareCount: vi.fn(),
  actionOpenCash: vi.fn(),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

/**
 * Contre-audit N1 (migration 20261205220000) : une caisse dont l'ouvreur a ete
 * supprime affichait "Ouverte par  a ...". Elle nomme desormais un compte supprime.
 */
describe('CashierPanel - ouvreur de la caisse', () => {
  afterEach(cleanup);

  const renderPanel = () =>
    render(
      <NextIntlClientProvider locale="fr-FR" messages={messages} timeZone="UTC">
        <CashierPanel tenantId="t-1" currency="XOF" canClose={false} />
      </NextIntlClientProvider>,
    );

  it('ouvreur supprime : "Ouverte par un compte supprime"', () => {
    state.openedByName = null;
    renderPanel();
    expect(screen.getByText(/^Ouverte par un compte supprimé à /)).toBeInTheDocument();
  });

  it('temoin : ouvreur present, son nom est affiche', () => {
    state.openedByName = 'Awa';
    renderPanel();
    expect(screen.getByText(/^Ouverte par Awa à /)).toBeInTheDocument();
  });
});
