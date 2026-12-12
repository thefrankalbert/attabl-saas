// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels } from '@/lib/permissions';
import type { Order } from '@/types/admin.types';

const pdf = vi.hoisted(() => ({ build: vi.fn(), save: vi.fn() }));
vi.mock('@/lib/pdf/table-pdf', () => ({ buildTablePdf: pdf.build }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn() } }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

import { OrdersTable } from '../OrdersTable';

const order = (id: string, n: string, price: number, qty: number): Order =>
  ({
    id,
    tenant_id: 't1',
    order_number: n,
    table_number: '3',
    total_price: price,
    status: 'pending',
    payment_status: 'paid',
    created_at: '2026-12-12T10:00:00Z',
    items: [{ id: 'i', name: 'Poulet', quantity: qty, price: 100 }],
  }) as unknown as Order;

function renderTable() {
  render(
    <NextIntlClientProvider locale="fr-FR" messages={messages}>
      <PermissionsProvider postes={['owner']} levels={getEffectiveLevels({ postes: ['owner'] })}>
        <OrdersTable
          orders={[order('a', 'CMD-A', 4500, 2), order('b', 'CMD-B', 1250, 1)]}
          formatValue={(n) => `${n} FCFA`}
          restaurantName="Chez Mariam"
          locale="fr-FR"
          adminBase="/sites/demo/admin"
          nowMs={Date.parse('2026-12-12T10:05:00Z')}
        />
      </PermissionsProvider>
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('OrdersTable: export PDF / CSV', () => {
  it('PDF principal: les commandes choisies, colonnes de l ecran, restaurant en en-tete', async () => {
    pdf.build.mockResolvedValue({ save: pdf.save });
    renderTable();
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Sélectionner la commande' })[0]);
    const pdfButton = await screen.findByRole('button', { name: /\(PDF\)/ });
    expect(pdfButton.className).toContain('bg-accent ');
    fireEvent.click(pdfButton);
    await waitFor(() => expect(pdf.save).toHaveBeenCalledTimes(1));
    const input = pdf.build.mock.calls[0][0];
    expect(input.restaurantName).toBe('Chez Mariam');
    expect(input.title).toBe('Commandes');
    expect(input.columns.map((c: { label: string }) => c.label)).toEqual([
      'Commande',
      'Heure',
      'Statut',
      'Paiement',
      'Montant',
      'Articles',
    ]);
    expect(input.rows).toHaveLength(1);
    expect(input.rows[0][0]).toBe('CMD-A');
    expect(input.rows[0].slice(4)).toEqual(['4500 FCFA', '2']);
    expect(pdf.save.mock.calls[0][0]).toMatch(/^commandes-\d{8}\.pdf$/);
  });

  it('CSV inchange: commandes.csv, aucun PDF (temoin negatif)', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    renderTable();
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Sélectionner la commande' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: /\(CSV\)/ }));
    expect(names).toEqual(['commandes.csv']);
    expect(pdf.build).not.toHaveBeenCalled();
  });
});
