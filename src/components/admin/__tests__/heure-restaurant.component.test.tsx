// @vitest-environment happy-dom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import type { KitchenOrder, Order, Tenant } from '@/types/admin.types';
import { getStatusStyle } from '@/lib/design-tokens';
import { generateReceiptHTML } from '@/lib/printing/receipt-html';
import { printKitchenTicket } from '@/lib/printing/kitchen-ticket';
import { useOrderRowView } from '../dashboard/use-order-row-view';
import { OrderInfoHeader } from '../order-details/OrderInfoHeader';
import AuditLogTable from '../audit-log/AuditLogTable';

// D051: la meme commande etait a 08:52 sur l'Accueil et 09:52 dans la liste.
// Chaque ecran lit le fuseau du restaurant, pose par le layout. Tokyo: aucun
// poste de travail ni la CI n'y est, l'heure de l'appareil ne peut pas passer.
const TZ = 'Asia/Tokyo';
const CREEE = '2026-12-24T08:52:14Z'; // 17:52:14 a Tokyo

const ouvrir = vi.hoisted(() => vi.fn<(html: string, f: unknown) => boolean>(() => true));
vi.mock('@/lib/printing/ouvrir-et-imprimer', () => ({ ouvrirEtImprimer: ouvrir }));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <NextIntlClientProvider locale="fr-FR" messages={messages} timeZone={TZ}>
    {children}
  </NextIntlClientProvider>
);
const order = {
  id: 'o1',
  tenant_id: 't1',
  order_number: 'CMD-20261224-060',
  table_number: '4',
  status: 'preparing',
  total_price: 5000,
  created_at: CREEE,
  items: [{ id: 'i1', name: 'Poulet', quantity: 1, price: 5000 }],
} as unknown as Order;

afterEach(cleanup);

describe('heure des commandes: fuseau du restaurant', () => {
  it('Accueil', () => {
    const { result } = renderHook(() => useOrderRowView(order, 'fr-FR', Date.parse(CREEE)), {
      wrapper,
    });
    expect(result.current.timeLabel).toBe('17:52');
  });

  it('detail de la commande', () => {
    const { container } = render(
      <OrderInfoHeader
        order={order}
        isComp={false}
        statusStyle={getStatusStyle('preparing')}
        displayTotal={5000}
        tipAmount={0}
        fmt={String}
        locale="fr-FR"
        serviceLabels={{}}
      />,
      { wrapper },
    );
    expect(container.textContent).toContain('17:52:14');
  });

  it('journal d audit', () => {
    const logs = [
      { id: 'l1', action: 'update', entity_type: 'order', created_at: CREEE },
    ] as unknown as React.ComponentProps<typeof AuditLogTable>['logs'];
    const { container } = render(<AuditLogTable logs={logs} />, { wrapper });
    expect(container.textContent).toContain('17:52');
  });

  it('recu et ticket cuisine', () => {
    const tenant = { name: 'Resto', currency: 'XOF' } as Tenant;
    expect(generateReceiptHTML(order, tenant, undefined, TZ)).toContain('17:52');
    printKitchenTicket(order as unknown as KitchenOrder, { timeZone: TZ });
    expect(ouvrir.mock.calls[0]?.[0]).toContain('17:52');
  });
});
