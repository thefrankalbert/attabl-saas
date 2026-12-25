// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OutboxEntry } from '@/lib/offline/outbox';
import { createIdbOutboxStore } from '@/lib/offline/outbox-idb';
import { setOutboxIdentity } from '@/lib/offline/outbox-identity';
import { OUTBOX_CHANGED_EVENT } from '@/lib/offline/submit-order';
import { useOrderOutbox } from '../useOrderOutbox';

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const store = createIdbOutboxStore();
const lose = async (id: string, over: Partial<OutboxEntry> = {}) => {
  const entry: OutboxEntry = {
    id,
    endpoint: '/api/orders/pos',
    body: {},
    createdAt: 0,
    attempts: 0,
    ownerUserId: 'u1',
    ownerTenantId: 'A',
    ...over,
  };
  await store.put(entry);
  await store.reject!(entry);
};
const journal = async () => (await store.listRejected!()).map((e) => e.id).sort();
const ids = (entries: OutboxEntry[]) => entries.map((e) => e.id).sort();

describe('ventes refusees : chacun les siennes', () => {
  afterEach(async () => {
    cleanup();
    setOutboxIdentity(null);
    await store.clearRejected!(await journal());
  });

  it('la caisse ne voit ni les ventes d un autre restaurant, ni les commandes du convive', async () => {
    await lose('a');
    await lose('ancienne', { ownerTenantId: undefined });
    await lose('b', { ownerTenantId: 'B' });
    await lose('convive', { endpoint: '/api/orders', ownerTenantId: undefined });
    setOutboxIdentity({ userId: 'u1', tenantId: 'A' });

    const staff = renderHook(() => useOrderOutbox());
    await waitFor(() => expect(ids(staff.result.current.rejected)).toEqual(['a', 'ancienne']));
    const guest = renderHook(() => useOrderOutbox('guest'));
    await waitFor(() => expect(ids(guest.result.current.rejected)).toEqual(['convive']));

    act(() => guest.result.current.dismissRejected());
    await waitFor(async () => expect(await journal()).toEqual(['a', 'ancienne', 'b']));
  });

  it('une vente perdue apres l affichage survit a "Vider la liste"', async () => {
    await lose('a');
    setOutboxIdentity({ userId: 'u1', tenantId: 'A' });
    const { result } = renderHook(() => useOrderOutbox());
    await waitFor(() => expect(ids(result.current.rejected)).toEqual(['a']));

    await lose('service-worker');
    act(() => result.current.dismissRejected());
    await waitFor(async () => expect(await journal()).toEqual(['service-worker']));
  });

  it('identite connue apres le montage : les ventes du restaurant apparaissent', async () => {
    await lose('a');
    const { result } = renderHook(() => useOrderOutbox());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(result.current.rejected).toEqual([]);

    setOutboxIdentity({ userId: 'u1', tenantId: 'A' });
    act(() => void window.dispatchEvent(new Event(OUTBOX_CHANGED_EVENT)));
    await waitFor(() => expect(ids(result.current.rejected)).toEqual(['a']));
  });

  it('page rechargee : la vente en file part, meme si l identite arrive apres le bandeau', async () => {
    const post = vi.fn(async () => new Response('{"success":true}', { status: 200 }));
    vi.stubGlobal('fetch', post);
    await store.put({
      id: 'en-file',
      endpoint: '/api/orders/pos',
      body: {},
      createdAt: Date.now(),
      attempts: 0,
      ownerUserId: 'u1',
      ownerTenantId: 'A',
    });

    // Ordre reel du layout : le bandeau d'abord, puis OutboxIdentity.
    renderHook(() => {
      useOrderOutbox();
      useEffect(() => {
        setOutboxIdentity({ userId: 'u1', tenantId: 'A' });
        window.dispatchEvent(new Event(OUTBOX_CHANGED_EVENT));
      }, []);
    });
    await waitFor(async () => expect(await store.getAll()).toEqual([]));
    expect(post).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
});
