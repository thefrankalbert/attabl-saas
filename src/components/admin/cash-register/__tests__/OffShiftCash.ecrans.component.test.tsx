// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import CashSessionHistory from '../CashSessionHistory';
import ManagerCashPanel from '../ManagerCashPanel';

const state = vi.hoisted(() => ({ offShiftCash: 0, cashAfterCount: 0 }));
const since = '2026-12-24T20:00:00Z';

vi.mock('@/hooks/queries/useCashRegister', () => ({
  cashKeys: { all: (id: string) => ['cash', id] },
  useMyCash: () => ({ data: { defaultFloat: 0, session: { id: 's-1', counted: false } } }),
  useCashPreview: () => ({
    data: {
      expected: 5000,
      counted: null,
      variance: null,
      cashAfterCount: state.cashAfterCount,
      offShiftCash: state.offShiftCash,
      offShiftSince: since,
    },
  }),
  useCashHistory: () => ({
    data: [
      {
        id: 's-1',
        status: 'open',
        openedAt: since,
        openedByName: 'Awa',
        openingFloat: 5000,
        countedAt: null,
        countedByName: null,
        countedAmount: null,
        closedAt: null,
        closedByName: null,
        expectedAmount: null,
        variance: null,
        closeNote: null,
        offShiftCash: state.offShiftCash,
        offShiftSince: since,
      },
    ],
    isLoading: false,
    error: null,
  }),
}));
vi.mock('@/app/actions/cash-session', () => ({
  actionCloseCash: vi.fn(),
  actionRequestRecount: vi.fn(),
  actionSetDefaultFloat: vi.fn(),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

describe.each([
  ['cloture du gerant', ManagerCashPanel],
  ['historique', CashSessionHistory],
])('especes hors service : %s', (_name, Screen) => {
  afterEach(cleanup);

  const show = (offShiftCash: number) => {
    state.offShiftCash = offShiftCash;
    render(
      <NextIntlClientProvider locale="fr-FR" messages={messages} timeZone="UTC">
        <Screen tenantId="t-1" currency="XAF" />
      </NextIntlClientProvider>,
    );
    return screen.queryAllByText(/trop tard pour la caisse comptée le/);
  };

  it('la ligne est affichee', () => expect(show(1000)).toHaveLength(1));
  it('temoin : rien a 0', () => expect(show(0)).toHaveLength(0));
});

describe('especes apres le comptage', () => {
  afterEach(cleanup);

  it.each([
    [700, /700 FCFA en espèces sont arrivés après le comptage/],
    [-500, /^500 FCFA en espèces ont été rendus après le comptage/],
  ])('%i', (cashAfterCount, text) => {
    Object.assign(state, { offShiftCash: 0, cashAfterCount });
    render(
      <NextIntlClientProvider locale="fr-FR" messages={messages} timeZone="UTC">
        <ManagerCashPanel tenantId="t-1" currency="XAF" />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});
