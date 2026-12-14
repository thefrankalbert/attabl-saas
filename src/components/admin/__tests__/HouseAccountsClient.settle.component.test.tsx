// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import messages from '@/messages/fr-FR.json';
import { PaymentMethodsProvider } from '@/contexts/PaymentMethodsContext';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels } from '@/lib/permissions';
import HouseAccountsClient from '../HouseAccountsClient';

const ACCOUNT_ID = '22222222-2222-4222-a222-222222222222';

vi.mock('@/app/actions/house-accounts', () => ({
  actionListHouseAccounts: vi.fn(async () => ({
    accounts: [
      {
        accountId: ACCOUNT_ID,
        name: 'Chambre 12',
        status: 'open',
        openOrders: 1,
        outstanding: 3500,
      },
    ],
  })),
  actionCreateHouseAccount: vi.fn(),
  actionSettleHouseAccount: vi.fn(),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

function renderClient(methods: readonly string[]) {
  const onError = (err: Error) => {
    throw err;
  };
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="fr-FR" messages={messages} onError={onError}>
        <PermissionsProvider
          postes={['manager']}
          levels={getEffectiveLevels({ postes: ['manager'], permission_overrides: {} })}
        >
          <PaymentMethodsProvider methods={methods}>
            <HouseAccountsClient tenantId="t" />
          </PaymentMethodsProvider>
        </PermissionsProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

async function openSettle() {
  // Le tableau (desktop) et les cartes (mobile) portent chacun un bouton Solder.
  const [bouton] = await screen.findAllByRole('button', { name: 'Solder' });
  fireEvent.click(bouton);
}

describe('HouseAccountsClient - solder avec le moyen reel (PC-01)', () => {
  afterEach(cleanup);

  it('especes seules: pas de selecteur, le solde part en especes sans reference', async () => {
    const { actionSettleHouseAccount } = await import('@/app/actions/house-accounts');
    const settle = vi.mocked(actionSettleHouseAccount);
    settle.mockReset();
    settle.mockResolvedValue({ success: true });
    renderClient(['cash']);
    await openSettle();
    expect(screen.queryByRole('radio', { name: 'Carte (terminal)' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Solder', hidden: false }));
    await waitFor(() => expect(settle).toHaveBeenCalledTimes(1));
    expect(settle).toHaveBeenCalledWith('t', ACCOUNT_ID, 'cash', undefined);
  });

  it('carte choisie: le solde part en carte, sans reference', async () => {
    const { actionSettleHouseAccount } = await import('@/app/actions/house-accounts');
    const settle = vi.mocked(actionSettleHouseAccount);
    settle.mockReset();
    settle.mockResolvedValue({ success: true });
    renderClient(['cash', 'card']);
    await openSettle();
    fireEvent.click(await screen.findByRole('radio', { name: 'Carte (terminal)' }));
    expect(screen.queryByLabelText(/Numéro de référence/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Solder', hidden: false }));
    await waitFor(() => expect(settle).toHaveBeenCalledTimes(1));
    expect(settle).toHaveBeenCalledWith('t', ACCOUNT_ID, 'card', undefined);
  });

  it('mobile money: bouton bloque sans reference, puis le solde part avec elle', async () => {
    const { actionSettleHouseAccount } = await import('@/app/actions/house-accounts');
    const settle = vi.mocked(actionSettleHouseAccount);
    settle.mockReset();
    settle.mockResolvedValue({ success: true });
    renderClient(['cash', 'wave']);
    await openSettle();
    fireEvent.click(await screen.findByRole('radio', { name: /Wave/ }));
    const bouton = () => screen.getByRole('button', { name: 'Solder', hidden: false });
    expect(bouton()).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Numéro de référence/i), {
      target: { value: 't_abcd1234efgh5678' },
    });
    expect(bouton()).toBeEnabled();
    fireEvent.click(bouton());
    await waitFor(() => expect(settle).toHaveBeenCalledTimes(1));
    expect(settle).toHaveBeenCalledWith('t', ACCOUNT_ID, 'wave', 'T_ABCD1234EFGH5678');
  });
});
