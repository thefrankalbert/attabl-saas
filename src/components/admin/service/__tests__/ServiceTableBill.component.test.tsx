// @vitest-environment happy-dom
import React from 'react';
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/fr-FR.json';
import type { TableBillOrder } from '@/services/order/table-bill';
import { ServiceTableBill } from '../ServiceTableBill';

const { can } = vi.hoisted(() => ({ can: vi.fn() }));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ can }) }));
vi.mock('../ReassignTableDialog', () => ({
  ReassignTableDialog: ({ orderId }: { orderId: string }) => <div role="dialog">{orderId}</div>,
}));

const order = (over: Partial<TableBillOrder> = {}): TableBillOrder => ({
  id: 'o1',
  orderNumber: 'CMD-1',
  createdAt: '2026-12-24T12:00:00Z',
  canMove: true,
  served: false,
  awaitingValidation: false,
  paymentStatus: 'pending',
  items: [],
  total: 5000,
  tip: 0,
  paid: 0,
  remaining: 5000,
  ...over,
});
const retry = vi.fn();
const ready = (orders: TableBillOrder[], remaining: number | null, refreshing = false) => ({
  status: 'ready' as const,
  bill: { orders, remaining },
  refreshing,
  retry,
});
const failed = { status: 'error' as const, bill: null, refreshing: false, retry };
const ui = (state: React.ComponentProps<typeof ServiceTableBill>['state']) => (
  <NextIntlClientProvider locale="fr-FR" messages={messages} timeZone="UTC">
    <ServiceTableBill state={state} currency="XAF" freeTables={[]} onReassigned={vi.fn()} />
  </NextIntlClientProvider>
);
const text = () => (document.body.textContent ?? '').replace(/\s/g, ' ');

describe('ServiceTableBill', () => {
  beforeEach(() => {
    can.mockReset().mockReturnValue(true);
    retry.mockReset();
  });

  it('montre le reste enregistre, et previent pendant une relecture', () => {
    const { rerender } = render(ui(ready([order()], 5000)));
    expect(text()).toContain('Reste à payer5 000');
    expect(text()).not.toContain('mise à jour');
    rerender(ui(ready([order()], 5000, true)));
    expect(text()).toContain('mise à jour...');
  });

  it('reste illisible : le dit, sans montant', () => {
    render(ui(ready([order({ paymentStatus: 'partial', paid: null, remaining: null })], null)));
    expect(text()).toContain('reste à voir à la caisse');
    expect(text()).not.toContain('Déjà payé');
  });

  it('commande a valider et plat sans nom : les deux se disent', () => {
    const item = { id: 'i1', name: '', quantity: 2, modifiers: [], notes: null };
    render(ui(ready([order({ awaitingValidation: true, items: [item] })], 5000)));
    expect(text()).toContain('À valider');
    expect(text()).toContain('x2 Article');
  });

  it('echec : message et bouton, jamais "aucune commande"', () => {
    render(ui(failed));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(text()).not.toContain('Aucune commande');
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('dit la vue partielle au serveur seulement, table vide comprise', () => {
    const { unmount } = render(ui(ready([order()], 5000)));
    expect(text()).not.toContain('un collègue');
    unmount();
    can.mockReturnValue(false);
    const { rerender } = render(ui(ready([order()], 5000)));
    expect(text()).toContain('un collègue');
    rerender(ui(ready([], 0)));
    expect(text()).toContain('un collègue');
  });

  it('Deplacer : nomme sa commande, survit a un echec, se ferme si elle part', () => {
    const both = [order(), order({ id: 'o2', orderNumber: 'CMD-2' })];
    const { rerender } = render(ui(ready(both, 10000)));
    fireEvent.click(screen.getByRole('button', { name: 'Déplacer vers une table CMD-2' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('o2');
    rerender(ui(failed));
    expect(screen.getByRole('dialog')).toHaveTextContent('o2');
    rerender(ui(ready([order()], 5000)));
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(ui(ready(both, 10000)));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
