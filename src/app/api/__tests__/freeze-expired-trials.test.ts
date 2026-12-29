import { beforeEach, describe, expect, it, vi } from 'vitest';

// Le cron enchaine deux formes de requete: un UPDATE ... SELECT (essais expires)
// et un SELECT ... LIMIT suivi d'un UPDATE ... IN (impayes, plafonnes). Le
// builder est donc chainable ET thenable: n'importe quel maillon peut terminer
// la chaine, et c'est `mockSelect` qui fournit le resultat.
const mockSelect = vi.fn();
type Builder = Record<string, unknown>;
const builder: Builder = {};
for (const method of ['from', 'update', 'eq', 'lt', 'is', 'in', 'order', 'limit', 'select']) {
  builder[method] = vi.fn(() => builder);
}
builder.then = (resolve: (value: unknown) => unknown) =>
  Promise.resolve(mockSelect()).then(resolve);

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => builder),
}));

vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

// B152: la purge legale partage ce passage quotidien; son appel est verifie.
const { mockPurge, mockCreateRetention } = vi.hoisted(() => {
  const mockPurge = vi.fn();
  return { mockPurge, mockCreateRetention: vi.fn(() => ({ executer: mockPurge })) };
});
vi.mock('@/services/retention.service', () => ({
  createRetentionService: mockCreateRetention,
}));

describe('GET /api/cron/freeze-expired-trials', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.stubEnv('CRON_SECRET', 'test-cron-secret');
    mockSelect.mockResolvedValue({ data: [{ id: 'a' }, { id: 'b' }], error: null });
    mockPurge.mockResolvedValue({ purged: 0 });
  });

  it('B152: appelle la purge legale une fois, avec le client service_role, et rend son bilan', async () => {
    const { GET } = await import('@/app/api/cron/freeze-expired-trials/route');
    const response = await GET(createRequest('Bearer test-cron-secret'));
    const json = (await response.json()) as { purge: unknown };

    expect(mockCreateRetention).toHaveBeenCalledWith(builder);
    expect(mockPurge).toHaveBeenCalledTimes(1);
    expect(json.purge).toEqual({ purged: 0 });
  });

  it('B152: 25 impayes candidats = plafond atteint, signale dans le journal', async () => {
    const { logger } = await import('@/lib/logger');
    mockSelect.mockResolvedValue({
      data: Array.from({ length: 25 }, (_, i) => ({ id: `t${i}` })),
      error: null,
    });
    const { GET } = await import('@/app/api/cron/freeze-expired-trials/route');
    await GET(createRequest('Bearer test-cron-secret'));

    expect(builder.limit).toHaveBeenCalledWith(25);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('Plafond de gels'),
      expect.objectContaining({ cap: 25 }),
    );
  });

  it('B152 temoin: sous le plafond, rien n est signale; sans autorisation, pas de purge', async () => {
    const { logger } = await import('@/lib/logger');
    const { GET } = await import('@/app/api/cron/freeze-expired-trials/route');
    await GET(createRequest('Bearer test-cron-secret'));
    expect(logger.warn).not.toHaveBeenCalledWith(
      expect.stringContaining('Plafond de gels'),
      expect.anything(),
    );

    mockPurge.mockClear();
    await GET(createRequest());
    expect(mockPurge).not.toHaveBeenCalled();
  });

  function createRequest(auth?: string): Request {
    return new Request('http://localhost/api/cron/freeze-expired-trials', {
      method: 'GET',
      headers: auth ? { authorization: auth } : {},
    });
  }

  it('returns 401 without bearer token', async () => {
    const { GET } = await import('@/app/api/cron/freeze-expired-trials/route');
    const response = await GET(createRequest());
    expect(response.status).toBe(401);
  });

  it('returns 503 when CRON_SECRET is missing', async () => {
    vi.stubEnv('CRON_SECRET', '');
    const { GET } = await import('@/app/api/cron/freeze-expired-trials/route');
    const response = await GET(createRequest('Bearer test-cron-secret'));
    expect(response.status).toBe(503);
  });

  it('freezes only expired, never-subscribed trials when authorized', async () => {
    const { GET } = await import('@/app/api/cron/freeze-expired-trials/route');
    const response = await GET(createRequest('Bearer test-cron-secret'));
    const json = (await response.json()) as { success: boolean; frozen: number };

    expect(response.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.frozen).toBe(2);
    // Le gel d'impaye est plafonne par execution: la migration retro-remplit
    // tous les impayes avec la meme date, ils franchissent donc le seuil le meme
    // jour. Sans plafond, une seule execution eteindrait toute la population.
    expect(builder.limit).toHaveBeenCalledWith(25);
    // Only trials that expired AND never got a Stripe subscription are frozen.
    // F6: le gel aligne is_active sur le webhook subscription.deleted. Sans lui,
    // la vitrine et POST /api/orders restaient ouverts pour un essai expire.
    //
    // LOT 7: le cron gele pour DEUX causes distinctes (essai expire, impaye
    // depasse). Elles ne partagent plus un seul payload: `charge.dispute.closed`
    // ne doit lever que le gel pose par un litige, donc chaque chemin ecrit la
    // sienne.
    expect(builder.update).toHaveBeenCalledWith({
      subscription_status: 'frozen',
      is_active: false,
      freeze_reason: 'trial_expired',
    });
    expect(builder.eq).toHaveBeenCalledWith('subscription_status', 'trial');
    expect(builder.is).toHaveBeenCalledWith('stripe_subscription_id', null);
  });

  // Gele a la corbeille, un restaurant ne pouvait plus en sortir.
  it('ne gele jamais un restaurant a la corbeille (essai, choix et gel des impayes)', async () => {
    const { GET } = await import('@/app/api/cron/freeze-expired-trials/route');
    await GET(createRequest('Bearer test-cron-secret'));
    const surCorbeille = vi
      .mocked(builder.is as () => unknown)
      .mock.calls.filter((c: unknown[]) => c[0] === 'deleted_at' && c[1] === null);
    expect(surCorbeille).toHaveLength(3);
  });

  // Decision produit du 2026-11-09: la cuisine finit les commandes d'avant la
  // fin d'essai. Le gel ferme la cuisine (proxy), donc il attend 12 h.
  it('ne gele un essai expire que 12 h apres trial_ends_at', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-09T02:00:00.000Z'));
    try {
      const { GET } = await import('@/app/api/cron/freeze-expired-trials/route');
      const response = await GET(createRequest('Bearer test-cron-secret'));
      expect(response.status).toBe(200);
      expect(builder.lt).toHaveBeenCalledWith('trial_ends_at', '2026-11-08T14:00:00.000Z');
      expect(builder.lt).not.toHaveBeenCalledWith('trial_ends_at', '2026-11-09T02:00:00.000Z');
    } finally {
      vi.useRealTimers();
    }
  });

  it('gele un impaye depasse avec sa propre cause', async () => {
    const { GET } = await import('@/app/api/cron/freeze-expired-trials/route');
    const response = await GET(createRequest('Bearer test-cron-secret'));
    expect(response.status).toBe(200);

    expect(builder.update).toHaveBeenCalledWith({
      subscription_status: 'frozen',
      is_active: false,
      freeze_reason: 'past_due_overdue',
    });
    expect(builder.in).toHaveBeenCalledWith('id', ['a', 'b']);
  });

  it('rejoue le gel sans la cause quand la colonne n existe pas encore', async () => {
    // Le code part en production AVANT la migration: un 42703 ne doit pas
    // empecher le gel, qui est la direction sure.
    mockSelect
      .mockResolvedValueOnce({
        data: null,
        error: { code: '42703', message: 'column tenants.freeze_reason does not exist' },
      })
      .mockResolvedValue({ data: [{ id: 'a' }], error: null });

    const { GET } = await import('@/app/api/cron/freeze-expired-trials/route');
    const response = await GET(createRequest('Bearer test-cron-secret'));

    expect(response.status).toBe(200);
    expect(builder.update).toHaveBeenCalledWith({
      subscription_status: 'frozen',
      is_active: false,
    });
  });

  it('returns 500 when the update fails', async () => {
    mockSelect.mockResolvedValue({ data: null, error: { message: 'db down' } });
    const { GET } = await import('@/app/api/cron/freeze-expired-trials/route');
    const response = await GET(createRequest('Bearer test-cron-secret'));
    expect(response.status).toBe(500);
  });
});
