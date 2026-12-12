// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, cleanup } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import SingleOrderClient from '@/components/admin/SingleOrderClient';
import type { Order, Tenant } from '@/types/admin.types';

// Constat du banc d'encaissements (2026-12-12): le recu imprime depuis la
// fiche d'une commande (page /admin/orders/[id]) affichait "Restaurant" sans
// adresse ni telephone, parce que la page ne transmettait pas le restaurant a
// la fiche. Depuis la liste des commandes, le restaurant etait bien transmis.

const seen = vi.hoisted(() => ({ tenant: undefined as unknown }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ back: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/components/admin/OrderDetails', () => ({
  default: (props: { tenant?: unknown }) => {
    seen.tenant = props.tenant;
    return null;
  },
}));

const order = {
  id: 'o1',
  tenant_id: 't1',
  order_number: 'CMD-1',
  status: 'pending',
  items: [],
} as unknown as Order;

describe('SingleOrderClient: le recu connait le restaurant', () => {
  afterEach(() => {
    cleanup();
    seen.tenant = undefined;
  });

  it('transmet le restaurant a la fiche de commande', () => {
    const tenant = { name: 'Chez Awa', address: 'Rue 12', phone: '+235 66 00 00 00' } as Tenant;
    render(
      <NextIntlClientProvider locale="fr-FR" messages={messages}>
        <SingleOrderClient order={order} tenant={tenant} />
      </NextIntlClientProvider>,
    );
    expect(seen.tenant).toBe(tenant);
  });
});
