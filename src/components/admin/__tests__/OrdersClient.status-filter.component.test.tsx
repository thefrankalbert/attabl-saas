// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import messages from '@/messages/fr-FR.json';
import type { Order } from '@/types/admin.types';
import type { OrderFilterStatus } from '@/lib/orders/status-filter';

// Filtre de statut de /orders: l'adresse gagne sur la session, un retour
// arriere qui retire `?status=` revient a "Toutes", et un clic de puce ne passe
// ni par router.push ni par router.replace (pas de requete serveur, la page reste).

const env = vi.hoisted(() => ({
  search: '',
  session: {} as Record<string, unknown>,
  push: vi.fn(),
  replace: vi.fn(),
}));

vi.mock('@/hooks/queries', () => ({ useOrders: () => ({ data: undefined }) }));
vi.mock('@/hooks/mutations', () => ({ useUpdateOrderStatus: () => ({ mutate: vi.fn() }) }));
vi.mock('@/hooks/useRealtimeSubscription', () => ({ useRealtimeSubscription: () => {} }));
vi.mock('@/hooks/useContextualShortcuts', () => ({ useContextualShortcuts: () => {} }));
vi.mock('@/hooks/useSessionState', async () => {
  const { useState } = await import('react');
  return { useSessionState: <T,>(k: string, v: T) => useState<T>((env.session[k] as T) ?? v) };
});
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: env.push, replace: env.replace, refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => '/sites/r/admin/orders',
  useSearchParams: () => new URLSearchParams(env.search),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/contexts/SoundContext', () => ({ useSound: () => ({ play: vi.fn() }) }));
vi.mock('@/hooks/queries/useTenantSettings', () => ({
  useTenantSettings: () => ({ data: { currency: 'XAF' } }),
}));
vi.mock('@/hooks/useDevice', () => ({ useDevice: () => ({ isTablet: false }) }));
vi.mock('@/components/admin/RoleGuard', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/admin/ResponsiveDataTable', () => ({ ResponsiveDataTable: () => null }));
vi.mock('@/components/admin/OrderDetails', () => ({ default: () => null }));
vi.mock('@/components/admin/AdminModal', () => ({ default: () => null }));
vi.mock('@/components/admin/orders/OrdersBulkActionBar', () => ({ default: () => null }));
vi.mock('@/components/admin/orders/OrdersBulkDeleteDialog', () => ({ default: () => null }));
vi.mock('@/components/admin/orders/OrderMobileCard', () => ({ default: () => null }));
vi.mock('@/components/admin/orders/AwaitingValidationPanel', () => ({ default: () => null }));
vi.mock('@/components/admin/ListPagination', () => ({ ListPagination: () => null }));
vi.mock('@/components/admin/orders/use-orders-columns', () => ({ useOrdersColumns: () => [] }));
vi.mock('@/components/admin/orders/use-order-status-config', () => ({
  useOrderStatusConfig: () => () => ({}),
}));
vi.mock('@/components/admin/orders/use-bulk-delete-orders', () => ({
  useBulkDeleteOrders: () => ({ handleBulkDelete: vi.fn(), isDeleting: false }),
}));
// La barre d'outils expose le filtre recu et les gestes de la vraie.
vi.mock('@/components/admin/orders/OrdersToolbar', () => ({
  default: ({
    statuses,
    onStatusesChange,
  }: {
    statuses: OrderFilterStatus[];
    onStatusesChange: (next: OrderFilterStatus[]) => void;
  }) => (
    <div>
      <output data-testid="filter">{statuses.join(',')}</output>
      <button onClick={() => onStatusesChange(['preparing'])}>preparing</button>
      <button onClick={() => onStatusesChange([])}>all</button>
    </div>
  ),
}));

import OrdersClient from '../OrdersClient';

const orders = [
  { id: 'o1', tenant_id: 't1', status: 'pending', table_number: 'T1', items: [] },
] as unknown as Order[];

function page() {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="fr-FR" messages={messages} timeZone="UTC">
        <OrdersClient tenantId="t1" initialOrders={orders} timeZone="UTC" />
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
}

const filter = () => screen.getByTestId('filter').textContent;

describe('Commandes: filtre de statut et adresse', () => {
  beforeEach(() => {
    env.search = '';
    env.session = {};
    env.push.mockClear();
    env.replace.mockClear();
    window.history.replaceState(null, '', '/sites/r/admin/orders');
  });
  afterEach(cleanup);

  it('sans adresse, la session garde son filtre (temoin)', () => {
    env.session = { 'orders:statusFilter:v2': ['ready'] };
    render(page());
    expect(filter()).toBe('ready');
  });

  it('l adresse gagne sur la session', () => {
    env.session = { 'orders:statusFilter:v2': ['ready'] };
    env.search = 'status=pending';
    render(page());
    expect(filter()).toBe('pending');
  });

  it('quand ?status= disparait apres avoir porte un filtre, retour a Toutes', () => {
    env.search = 'status=pending';
    const { rerender } = render(page());
    expect(filter()).toBe('pending');
    env.search = '';
    rerender(page());
    expect(filter()).toBe('');
  });

  it('un clic de puce met l adresse a jour sans navigation et garde la page', () => {
    window.history.replaceState(null, '', '/sites/r/admin/orders?page=2');
    const spy = vi.spyOn(window.history, 'replaceState');
    render(page());
    fireEvent.click(screen.getByText('preparing'));
    expect(spy).toHaveBeenCalledTimes(1);
    // Etat `null`: sinon Next ne synchronise pas useSearchParams.
    expect(spy.mock.calls[0]?.[0]).toBeNull();
    const url = String(spy.mock.calls[0]?.[2]);
    expect(url).toContain('page=2');
    expect(url).toContain('status=preparing');
    expect(env.push).not.toHaveBeenCalled();
    expect(env.replace).not.toHaveBeenCalled();
    expect(filter()).toBe('preparing');

    fireEvent.click(screen.getByText('all'));
    const back = String(spy.mock.calls[1]?.[2]);
    expect(back).toContain('page=2');
    expect(back).not.toContain('status=');
    spy.mockRestore();
  });
});
