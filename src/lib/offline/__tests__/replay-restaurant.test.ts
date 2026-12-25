// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOutbox, MAX_ATTEMPTS, type OutboxEntry } from '../outbox';
import { replayOrderEntry } from '../outbox-replay';
import { submitOrder } from '../submit-order';
import { setOutboxIdentity } from '../outbox-identity';

const answer = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status }));
const unknown = { error: 'Restaurant non identifie', code: 'restaurant_inconnu' };
const asFetch = (f: unknown) => f as typeof fetch;

function memoryOutbox() {
  const rows = new Map<string, OutboxEntry>();
  return {
    rows,
    outbox: createOutbox({
      put: async (e) => void rows.set(e.id, e),
      getAll: async () => [...rows.values()],
      delete: async (id) => void rows.delete(id),
    }),
  };
}

const sell = (outbox: ReturnType<typeof memoryOutbox>['outbox'], f: unknown) =>
  submitOrder({
    endpoint: '/api/orders/pos',
    body: { items: [] },
    clientRequestId: 'k1',
    fetchImpl: asFetch(f),
    outbox,
  });

describe('le restaurant suit le geste hors ligne', () => {
  afterEach(() => window.history.replaceState({}, '', '/'));

  it('ecrit le restaurant de la page dans la file et le transmet au rejeu', async () => {
    window.history.replaceState({}, '', '/sites/lepicurien/admin/pos');
    const { rows, outbox } = memoryOutbox();
    await sell(outbox, vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    expect(rows.get('k1')?.siteSlug).toBe('lepicurien');

    // Le service worker rejoue depuis une autre page, ou sans page.
    window.history.replaceState({}, '', '/sites/autre/admin');
    const f = answer(200, { success: true });
    await outbox.drain((e) => replayOrderEntry(e, asFetch(f)));
    expect(f).toHaveBeenCalledWith(
      '/api/orders/pos',
      expect.objectContaining({ referrer: '/sites/lepicurien/' }),
    );
    expect(rows.size).toBe(0);
  });

  it('sous-domaine : rien a transmettre, l hote dit le restaurant', async () => {
    window.history.replaceState({}, '', '/admin/pos');
    const { rows, outbox } = memoryOutbox();
    await sell(outbox, vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const f = answer(200, { success: true });
    await outbox.drain((e) => replayOrderEntry(e, asFetch(f)));
    expect((f.mock.calls[0] as unknown[])[1]).not.toHaveProperty('referrer');
    expect(rows.size).toBe(0);
  });

  it('entree d avant ce champ, restaurant inconnu : reste en file sans user ses tentatives', async () => {
    const { rows, outbox } = memoryOutbox();
    await sell(outbox, vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    for (let i = 0; i < MAX_ATTEMPTS + 3; i++) {
      await outbox.drain((e) => replayOrderEntry(e, asFetch(answer(409, unknown))));
    }
    expect(rows.get('k1')?.attempts).toBe(0);
  });

  it('un autre 409 (rejeu concurrent) compte toujours comme une tentative', async () => {
    const { rows, outbox } = memoryOutbox();
    await sell(outbox, vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await outbox.drain((e) => replayOrderEntry(e, asFetch(answer(409, { error: 'en vol' }))));
    expect(rows.get('k1')?.attempts).toBe(1);
  });

  it('en ligne, restaurant inconnu : refus immediat, pas une fausse attente de reseau', async () => {
    const { rows, outbox } = memoryOutbox();
    expect(await sell(outbox, answer(409, unknown))).toMatchObject({
      status: 'rejected',
      code: 'restaurant_inconnu',
    });
    expect(rows.size).toBe(0);
    expect(await sell(outbox, answer(409, { error: 'en vol' }))).toMatchObject({
      status: 'queued',
    });
  });

  it('restaurant change pendant l envoi : la vente reste celle du restaurant du geste', async () => {
    window.history.replaceState({}, '', '/sites/a/admin/pos');
    setOutboxIdentity({ userId: 'u', tenantId: 'A' });
    const { rows, outbox } = memoryOutbox();
    const f = vi.fn(async () => {
      // Le selecteur passe a B sans recharger, puis le reseau tombe.
      window.history.replaceState({}, '', '/sites/b/admin/pos');
      setOutboxIdentity({ userId: 'u', tenantId: 'B' });
      throw new DOMException('trop long', 'TimeoutError');
    });
    await sell(outbox, f);
    setOutboxIdentity(null);
    expect(rows.get('k1')).toMatchObject({ siteSlug: 'a', ownerTenantId: 'A' });
    // Le second essai apres expiration vise aussi le restaurant du geste.
    expect(f).toHaveBeenCalledTimes(2);
    expect((f.mock.calls[1] as unknown[])[1]).toMatchObject({ referrer: '/sites/a/' });
  });

  it.each([
    [503, 0],
    [429, 0],
    [500, 1],
    [403, 1],
  ])('reponse %i : %i tentative usee', async (status, attempts) => {
    const { rows, outbox } = memoryOutbox();
    await sell(outbox, vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await outbox.drain((e) => replayOrderEntry(e, asFetch(answer(status, {}))));
    expect(rows.get('k1')?.attempts).toBe(attempts);
  });
});
