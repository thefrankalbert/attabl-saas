// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import MySalesClient from '../MySalesClient';
import type { MySales } from '@/hooks/queries/useMySales';
import { formatCurrencyMinor } from '@/lib/utils/money';

vi.mock('@/components/admin/AdminPageHeader', () => ({
  default: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

const state = vi.hoisted(() => ({
  data: undefined as unknown,
  isLoading: false,
  error: null as unknown,
  refetch: vi.fn(),
}));
vi.mock('@/hooks/queries/useMySales', () => ({
  useMySales: () => ({
    data: state.data,
    isLoading: state.isLoading,
    error: state.error,
    refetch: state.refetch,
  }),
}));

const fmt = (n: number) => formatCurrencyMinor(n, 'XAF');
// Les espaces fines du formateur varient : on compare sans espaces.
const flat = (s: string) => s.replace(/\s/g, '');
const hasAmount = (n: number) =>
  screen.getAllByText((_, el) => !!el && flat(el.textContent ?? '') === flat(fmt(n))).length > 0;

function renderClient() {
  return render(
    <NextIntlClientProvider locale="fr-FR" messages={messages}>
      <MySalesClient tenantId="t1" currency="XAF" timezone="Africa/Ouagadougou" />
    </NextIntlClientProvider>,
  );
}

const SALES: MySales = {
  orders: { count: 4, amount: 23000 },
  collected: [
    { method: 'cash', count: 3, amount: 15000 },
    { method: 'card', count: 1, amount: 6000 },
  ],
  collectedTotal: 21000,
};

beforeEach(() => {
  state.data = SALES;
  state.isLoading = false;
  state.error = null;
  state.refetch.mockReset();
});
afterEach(cleanup);

describe('MySalesClient', () => {
  it('affiche les deux tuiles et la liste par moyen de paiement', async () => {
    renderClient();
    await waitFor(() => expect(screen.getByText("Commandes que j'ai servies")).toBeInTheDocument());
    expect(screen.getByText("Ce que j'ai encaissé")).toBeInTheDocument();
    expect(screen.getByText('4 commandes')).toBeInTheDocument();
    expect(hasAmount(23000)).toBe(true);
    expect(hasAmount(21000)).toBe(true);
    expect(screen.getByText('Encaissé par moyen de paiement')).toBeInTheDocument();
    expect(screen.getByText('3 paiements')).toBeInTheDocument();
    expect(screen.getByText('1 paiement')).toBeInTheDocument();
    expect(hasAmount(15000)).toBe(true);
    expect(hasAmount(6000)).toBe(true);
    expect(screen.queryByText('Aucun encaissement sur cette période.')).toBeNull();
  });

  it('etat vide : aucune commande, aucun encaissement, jamais de faux montant', async () => {
    state.data = { orders: { count: 0, amount: 0 }, collected: [], collectedTotal: 0 };
    renderClient();
    await waitFor(() => expect(screen.getByText('Aucune commande')).toBeInTheDocument());
    expect(screen.getByText('Aucun encaissement sur cette période.')).toBeInTheDocument();
    expect(screen.queryByText('3 paiements')).toBeNull();
  });

  it('chargement : des blocs d attente, ni tuile ni message d erreur (temoin)', async () => {
    state.data = undefined;
    state.isLoading = true;
    const { container } = renderClient();
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByText("Commandes que j'ai servies")).toBeNull();
    expect(screen.queryByText(messages.mySales.loadError)).toBeNull();
  });

  it('erreur : message et bouton Reessayer qui relance la requete', async () => {
    state.data = undefined;
    state.error = new Error('rpc');
    renderClient();
    expect(screen.getByText(messages.mySales.loadError)).toBeInTheDocument();
    expect(screen.queryByText("Commandes que j'ai servies")).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(state.refetch).toHaveBeenCalledTimes(1);
  });
});
