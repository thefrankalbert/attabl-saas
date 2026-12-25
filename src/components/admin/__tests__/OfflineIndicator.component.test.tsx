// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en-US.json';
import fr from '@/messages/fr-FR.json';
import type { OutboxEntry } from '@/lib/offline/outbox';

const { outbox } = vi.hoisted(() => ({
  outbox: { pending: 0, rejected: [] as OutboxEntry[], dismissRejected: vi.fn() },
}));
vi.mock('@/hooks/useOrderOutbox', () => ({ useOrderOutbox: () => outbox }));
vi.mock('@/hooks/useNetworkStatus', () => ({
  useNetworkStatus: () => ({ isOnline: true, wasOffline: false }),
}));

import { OfflineIndicator } from '../OfflineIndicator';

const entry = (over: Partial<OutboxEntry>): OutboxEntry => ({
  id: crypto.randomUUID(),
  endpoint: '/api/orders/pos',
  body: {},
  createdAt: Date.UTC(2026, 11, 24, 12),
  attempts: 0,
  lastError: 'expired',
  ...over,
});

const show = (locale: 'fr-FR' | 'en-US' = 'fr-FR') => {
  const onError = vi.fn();
  render(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === 'fr-FR' ? fr : en}
      timeZone="UTC"
      onError={onError}
    >
      <OfflineIndicator />
    </NextIntlClientProvider>,
  );
  return onError;
};

describe('ventes hors ligne refusees', () => {
  beforeEach(() => {
    outbox.dismissRejected.mockReset();
    outbox.rejected = [
      entry({
        body: {
          table_number: 'T4',
          items: [{ quantity: 2 }],
          payment_method: 'orange_money',
          payment_reference: 'OM-4512',
          coupon_code: 'NOEL10',
        },
        detail: { lines: ['2 x Poulet braisé (Grand)'], amount: '9 000 FCFA', tip: '500 FCFA' },
      }),
      entry({ body: { items: [{ quantity: 2 }, { quantity: 1 }] } }),
      entry({
        endpoint: '/api/orders/mutations',
        body: { type: 'pay', method: 'cash' },
        detail: { lines: ['CMD-12'], amount: '5 000 FCFA' },
        lastError: 'http_422',
      }),
      entry({ endpoint: '/api/orders/mutations', body: { type: 'status', status: 'ready' } }),
    ];
  });
  afterEach(cleanup);

  it('montre la table, les articles et le montant avant d effacer quoi que ce soit', async () => {
    const onError = show();
    fireEvent.click(screen.getByRole('button', { name: /Voir le détail/ }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('Vente - Table T4')).toBeInTheDocument();
    expect(dialog.getByText('2 x Poulet braisé (Grand)')).toBeInTheDocument();
    expect(dialog.getByText('9 000 FCFA')).toBeInTheDocument();
    expect(dialog.getByText('Code promo NOEL10')).toBeInTheDocument();
    expect(dialog.getByText('Dont pourboire 500 FCFA')).toBeInTheDocument();
    // Vente mise en file par la version precedente : au moins le nombre d'articles.
    expect(dialog.getByText('3 articles')).toBeInTheDocument();
    expect(dialog.getByText('Paiement')).toBeInTheDocument();
    expect(dialog.getByText('CMD-12')).toBeInTheDocument();
    // Deja encaissee ou pas, et avec quelle reference.
    expect(dialog.getByText('Orange Money - OM-4512')).toBeInTheDocument();
    expect(dialog.getByText('Non payée')).toBeInTheDocument();
    expect(dialog.getByText('Espèces')).toBeInTheDocument();
    expect(dialog.getByText(/^1 changement non envoyé/)).toBeInTheDocument();
    expect(outbox.dismissRejected).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it('fermer garde la liste ; seul "Vider la liste" la vide', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: /Voir le détail/ }));
    fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(outbox.dismissRejected).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Voir le détail/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Vider la liste' }));
    const confirm = within(await screen.findByRole('alertdialog'));
    expect(confirm.getByText(/^Ces 4 lignes seront effacées/)).toBeVisible();
    // Un seul appui ne suffit pas : c'est le dernier endroit ou ces ventes existent.
    expect(outbox.dismissRejected).not.toHaveBeenCalled();
    fireEvent.click(confirm.getByRole('button', { name: 'Vider la liste' }));
    expect(outbox.dismissRejected).toHaveBeenCalledOnce();
  });

  it('vente envoyee en arriere-plan avec un ecart : le dit, sans bouton Renvoyer', async () => {
    const detail = { lines: [], amount: '5 000 FCFA', amountMinor: 5000, currency: 'XAF' };
    const body = { items: [{ quantity: 1 }], payment_method: 'cash', collected_minor: 5000 };
    outbox.rejected = [
      entry({ body, detail, notice: { due: 500, orderNumber: 'CMD-9' } }),
      entry({ body, detail }),
      entry({ endpoint: '/api/orders/mutations', body: { type: 'pay', method: 'cash' } }),
    ];
    show();
    fireEvent.click(screen.getByRole('button', { name: /Voir le détail/ }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(/il reste 500 FCFA à encaisser/)).toBeInTheDocument();
    expect(dialog.getByText(/Vente envoyée CMD-9/)).toBeInTheDocument();
    expect(dialog.getAllByRole('button', { name: /^Renvoyer/ })).toHaveLength(1);
    expect(dialog.getByText(/un paiement seul ne se renvoie pas/)).toBeInTheDocument();
    expect(dialog.getAllByRole('button', { name: /^Vu : / })).toHaveLength(1);
    // La vente deja envoyee ne se perd pas : seule l'autre compte dans la somme effacee.
    fireEvent.click(dialog.getByRole('button', { name: 'Vider la liste' }));
    expect(await screen.findByText(/au moins 5\s000 FCFA/)).toBeInTheDocument();
  });

  it('en anglais, aucun texte manquant', async () => {
    const onError = show('en-US');
    fireEvent.click(screen.getByRole('button', { name: /See details/ }));
    expect(await screen.findByText('Sale - Table T4')).toBeInTheDocument();
    expect(onError).not.toHaveBeenCalled();
  });
});
