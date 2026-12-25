import { describe, it, expect, vi } from 'vitest';
import { submitOrder, replayOrderEntry } from '../submit-order';
import type { Outbox, OutboxEntry } from '../outbox';

/** Minimal fake outbox capturing enqueued entries. */
function fakeOutbox() {
  const entries: OutboxEntry[] = [];
  const outbox = {
    enqueue: vi.fn(async (input: { id: string; endpoint: string; body: unknown; now: number }) => {
      const entry: OutboxEntry = { ...input, attempts: 0, createdAt: input.now };
      entries.push(entry);
      return entry;
    }),
  } as unknown as Outbox;
  return { outbox, entries };
}

function jsonResponse(status: number, body: unknown): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

describe('submitOrder', () => {
  it('injects client_request_id and returns sent on 2xx', async () => {
    const { outbox } = fakeOutbox();
    const captured: RequestInit[] = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      void url;
      if (init) captured.push(init);
      return jsonResponse(200, { success: true, orderId: 'o1' });
    });

    const result = await submitOrder({
      endpoint: '/api/orders/pos',
      body: { table_number: '5' },
      clientRequestId: 'key-1',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      outbox,
    });

    expect(result).toEqual({ status: 'sent', data: { success: true, orderId: 'o1' } });
    const sentBody = JSON.parse(captured[0]?.body as string);
    expect(sentBody.client_request_id).toBe('key-1');
    expect(sentBody.table_number).toBe('5');
  });

  it('queues durably on a network failure', async () => {
    const { outbox, entries } = fakeOutbox();
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });

    const result = await submitOrder({
      endpoint: '/api/orders/pos',
      body: {},
      clientRequestId: 'key-2',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      outbox,
      now: 123,
    });

    expect(result).toEqual({ status: 'queued' });
    expect(entries).toHaveLength(1);
    expect(entries[0]?.id).toBe('key-2');
    expect((entries[0]?.body as { client_request_id: string }).client_request_id).toBe('key-2');
  });

  it('garde le detail de la vente en file, sans jamais l envoyer au serveur', async () => {
    const { outbox, entries } = fakeOutbox();
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const detail = { lines: ['2 x Poulet'], amount: '9 000 FCFA' };
    await submitOrder({
      endpoint: '/api/orders/pos',
      body: {},
      clientRequestId: 'key-detail',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      outbox,
      detail,
    });
    expect(entries[0]?.detail).toEqual(detail);
    expect(fetchImpl.mock.calls[0][1].body).not.toContain('Poulet');
  });

  /**
   * Audit du 2026-11-24: sous charge, la requete expirait cote client alors que
   * le serveur creait la commande, et la page disait "pas encore arrivee".
   * On retente UNE fois avec la meme cle: si le serveur a la commande, il la rend.
   */
  it('portail wifi qui repond 200 sans confirmer : la vente est mise en file', async () => {
    const { outbox, entries } = fakeOutbox();
    const result = await submitOrder({
      endpoint: '/api/orders/pos',
      body: {},
      clientRequestId: 'k-portail',
      fetchImpl: vi.fn(async () => jsonResponse(200, {})) as unknown as typeof fetch,
      outbox,
    });
    expect(result).toEqual({ status: 'queued' });
    expect(entries).toHaveLength(1);
  });

  it('retries once with the same key after a timeout and returns sent', async () => {
    const { outbox, entries } = fakeOutbox();
    const bodies: string[] = [];
    let calls = 0;
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      calls += 1;
      bodies.push(init?.body as string);
      if (calls === 1) throw new DOMException('timed out', 'TimeoutError');
      return jsonResponse(200, { success: true, orderId: 'o-late' });
    });

    const result = await submitOrder({
      endpoint: '/api/orders',
      body: {},
      clientRequestId: 'key-timeout',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      outbox,
    });

    expect(result).toEqual({ status: 'sent', data: { success: true, orderId: 'o-late' } });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(bodies[0]).toBe(bodies[1]);
    expect(JSON.parse(bodies[1] ?? '{}').client_request_id).toBe('key-timeout');
    expect(entries).toHaveLength(0);
  });

  it('queues as unconfirmed when the retry also times out', async () => {
    const { outbox, entries } = fakeOutbox();
    const fetchImpl = vi.fn(async () => {
      throw new DOMException('timed out', 'TimeoutError');
    });

    const result = await submitOrder({
      endpoint: '/api/orders',
      body: {},
      clientRequestId: 'key-timeout-2',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      outbox,
    });

    expect(result).toEqual({ status: 'queued', unconfirmed: true });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(entries).toHaveLength(1);
  });

  it('does not retry on a plain network failure (offline stays an offline queue)', async () => {
    const { outbox } = fakeOutbox();
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });

    const result = await submitOrder({
      endpoint: '/api/orders',
      body: {},
      clientRequestId: 'key-offline',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      outbox,
    });

    expect(result).toEqual({ status: 'queued' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('queues on a transient 5xx', async () => {
    const { outbox, entries } = fakeOutbox();
    const fetchImpl = vi.fn(async () => jsonResponse(503, { error: 'unavailable' }));

    const result = await submitOrder({
      endpoint: '/api/orders/pos',
      body: {},
      clientRequestId: 'key-3',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      outbox,
    });

    expect(result.status).toBe('queued');
    expect(entries).toHaveLength(1);
  });

  it('queues on a 401 instead of rejecting (session can recover)', async () => {
    const { outbox, entries } = fakeOutbox();
    const fetchImpl = vi.fn(async () => jsonResponse(401, { error: 'Non authentifie' }));

    const result = await submitOrder({
      endpoint: '/api/orders/pos',
      body: {},
      clientRequestId: 'key-401',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      outbox,
    });

    expect(result.status).toBe('queued');
    expect(entries).toHaveLength(1);
  });

  /**
   * Audit du 2026-11-14: la commande CONVIVE refusee en 401/403 (option hors
   * forfait, restaurant coupe) etait mise en file, et le client voyait
   * "Commande enregistree" alors que la cuisine ne la recevrait jamais.
   */
  it('rejects (does not queue) a guest order refused with 401/403', async () => {
    for (const status of [401, 403]) {
      const { outbox, entries } = fakeOutbox();
      const fetchImpl = vi.fn(async () =>
        jsonResponse(status, { error: 'Les pourboires ne sont pas inclus dans votre plan.' }),
      );
      const result = await submitOrder({
        endpoint: '/api/orders',
        body: {},
        clientRequestId: `guest-${status}`,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        outbox,
      });
      expect(result).toMatchObject({
        status: 'rejected',
        error: 'Les pourboires ne sont pas inclus dans votre plan.',
      });
      expect(entries).toHaveLength(0);
    }
  });

  it('rejects (does not queue) on a 4xx business error', async () => {
    const { outbox, entries } = fakeOutbox();
    const fetchImpl = vi.fn(async () =>
      jsonResponse(400, { error: 'Prix a change', details: ['Pizza'] }),
    );

    const result = await submitOrder({
      endpoint: '/api/orders/pos',
      body: {},
      clientRequestId: 'key-4',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      outbox,
    });

    expect(result).toEqual({ status: 'rejected', error: 'Prix a change', details: ['Pizza'] });
    expect(entries).toHaveLength(0);
  });

  // M2 (audit fonctionnel 2026-12-18): un refus metier de la caisse s'affiche
  // tout de suite. Temoin: un 401/403 SANS la marque (session) reste en file.
  it('rejects at once a POS 401/403 marked definitif (business refusal)', async () => {
    for (const status of [401, 403]) {
      const { outbox, entries } = fakeOutbox();
      const fetchImpl = vi.fn(async () =>
        jsonResponse(status, { error: "L'abonnement n'est plus actif", definitif: true }),
      );
      const result = await submitOrder({
        endpoint: '/api/orders/pos',
        body: {},
        clientRequestId: `key-def-${status}`,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        outbox,
      });
      expect(result).toEqual({
        status: 'rejected',
        error: "L'abonnement n'est plus actif",
        code: undefined,
      });
      expect(entries).toHaveLength(0);
    }
  });

  it('temoin: still queues a POS 401/403 without the mark (expired session)', async () => {
    for (const status of [401, 403]) {
      const { outbox, entries } = fakeOutbox();
      const fetchImpl = vi.fn(async () => jsonResponse(status, { error: 'Non authentifie' }));
      const result = await submitOrder({
        endpoint: '/api/orders/pos',
        body: {},
        clientRequestId: `key-sess-${status}`,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        outbox,
      });
      expect(result.status).toBe('queued');
      expect(entries).toHaveLength(1);
    }
  });

  it('returns failed when there is no durable store and the network is down', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('offline');
    });

    const result = await submitOrder({
      endpoint: '/api/orders/pos',
      body: {},
      clientRequestId: 'key-5',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      outbox: null,
    });

    expect(result.status).toBe('failed');
  });
});

describe('replayOrderEntry', () => {
  const entry = { endpoint: '/api/orders/pos', body: { client_request_id: 'k' } };

  it('returns success on 2xx', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, { success: true, orderId: 'o' }));
    expect(await replayOrderEntry(entry, fetchImpl as unknown as typeof fetch)).toEqual({
      kind: 'success',
    });
  });

  it('returns retry that counts as an attempt on a server 5xx', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(500, {}));
    const outcome = await replayOrderEntry(entry, fetchImpl as unknown as typeof fetch);
    expect(outcome).toMatchObject({ kind: 'retry', countsAsAttempt: true });
  });

  it('retries a 401/403 but counts it (bounded, never an immortal entry)', async () => {
    for (const status of [401, 403]) {
      const fetchImpl = vi.fn(async () => jsonResponse(status, { error: 'Non authentifie' }));
      const outcome = await replayOrderEntry(entry, fetchImpl as unknown as typeof fetch);
      // Retryable (a session refreshes on reconnect) but bounded: a genuinely
      // forbidden request must eventually surface, not loop forever.
      expect(outcome).toMatchObject({ kind: 'retry', countsAsAttempt: true });
    }
  });

  it('drops a queued GUEST order refused with 401/403 instead of replaying it', async () => {
    const guest = { endpoint: '/api/orders', body: { client_request_id: 'g' } };
    for (const status of [401, 403]) {
      const fetchImpl = vi.fn(async () => jsonResponse(status, { error: 'Refus' }));
      const outcome = await replayOrderEntry(guest, fetchImpl as unknown as typeof fetch);
      expect(outcome).toEqual({ kind: 'permanent', reason: 'Refus' });
    }
  });

  it('drops a queued POS order whose 401/403 is marked definitif', async () => {
    for (const status of [401, 403]) {
      const fetchImpl = vi.fn(async () =>
        jsonResponse(status, { error: 'Option hors offre', definitif: true }),
      );
      const outcome = await replayOrderEntry(entry, fetchImpl as unknown as typeof fetch);
      expect(outcome).toEqual({ kind: 'permanent', reason: 'Option hors offre' });
    }
  });

  it('returns retry that does NOT count as an attempt on a network throw', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('down');
    });
    const outcome = await replayOrderEntry(entry, fetchImpl as unknown as typeof fetch);
    expect(outcome).toMatchObject({ kind: 'retry', countsAsAttempt: false });
  });

  it('returns permanent on a genuine 4xx business reject', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(422, { error: 'stock epuise' }));
    const outcome = await replayOrderEntry(entry, fetchImpl as unknown as typeof fetch);
    expect(outcome).toEqual({ kind: 'permanent', reason: 'stock epuise' });
  });

  it('retries a 409 (concurrent replay of the same idempotency key in flight)', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(409, { error: 'Requete en cours' }));
    const outcome = await replayOrderEntry(entry, fetchImpl as unknown as typeof fetch);
    expect(outcome).toMatchObject({ kind: 'retry', countsAsAttempt: true });
  });
});
