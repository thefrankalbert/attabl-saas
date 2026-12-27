import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRpc = vi.fn();
const mockLogger = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }));

const mockTenantsIn = vi.fn();
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    rpc: mockRpc,
    from: (table: string) => {
      if (table !== 'tenants') throw new Error(`table inattendue: ${table}`);
      return { select: () => ({ in: mockTenantsIn }) };
    },
  })),
}));

vi.mock('@/lib/logger', () => ({ logger: mockLogger }));

const formule = (id: string, plan: string) => ({
  id,
  subscription_plan: plan,
  subscription_status: 'active',
  trial_ends_at: null,
});

const URL_ROUTE = 'http://localhost/api/cron/stock-verification';
const request = (auth?: string) =>
  new Request(URL_ROUTE, { method: 'GET', headers: auth ? { authorization: auth } : {} });

/** Seuls les appels du verificateur (le battement du moniteur n'appelle pas rpc). */
const anomalyLogs = () =>
  mockLogger.error.mock.calls.filter(([msg]) => String(msg).startsWith('Stock: anomalies'));

describe('GET /api/cron/stock-verification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.stubEnv('CRON_SECRET', 'test-cron-secret');
    mockRpc.mockResolvedValue({ data: [], error: null });
    mockTenantsIn.mockResolvedValue({
      data: [formule('A', 'pro'), formule('B', 'pro'), formule('P', 'pro')],
      error: null,
    });
  });

  it('refuse sans le secret de la tache', async () => {
    const { GET } = await import('@/app/api/cron/stock-verification/route');
    expect((await GET(request())).status).toBe(401);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('503 quand CRON_SECRET manque', async () => {
    vi.stubEnv('CRON_SECRET', '');
    const { GET } = await import('@/app/api/cron/stock-verification/route');
    expect((await GET(request('Bearer test-cron-secret'))).status).toBe(503);
  });

  it('base saine : 0 partout, aucune alerte, fenetre de 48 h', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-22T04:00:00Z'), toFake: ['Date'] });
    const { GET } = await import('@/app/api/cron/stock-verification/route');
    const response = await GET(request('Bearer test-cron-secret'));
    vi.useRealTimers();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      ecart: 0,
      vente_non_deduite: 0,
      annulation_sans_retour: 0,
      restaurants: 0,
      rattrapees: 0,
    });
    expect(mockRpc).toHaveBeenCalledWith('verifier_registre_stock', {
      p_depuis: '2026-12-20T04:00:00.000Z',
    });
    expect(anomalyLogs()).toHaveLength(0);
  });

  it('anomalies : comptees par sorte et par restaurant, et une alerte part', async () => {
    mockRpc.mockResolvedValue({
      data: [
        { tenant_id: 'A', anomalie: 'ecart', objet: 'ing-1', valeur: -2.5 },
        { tenant_id: 'A', anomalie: 'vente_non_deduite', objet: 'cmd-1', valeur: 1 },
        { tenant_id: 'B', anomalie: 'annulation_sans_retour', objet: 'cmd-2', valeur: 1 },
        { tenant_id: 'B', anomalie: 'ecart', objet: 'ing-2', valeur: 3 },
      ],
      error: null,
    });
    const { GET } = await import('@/app/api/cron/stock-verification/route');
    const response = await GET(request('Bearer test-cron-secret'));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      ecart: 2,
      vente_non_deduite: 1,
      annulation_sans_retour: 1,
      restaurants: 2,
      rattrapees: 0,
    });
    expect(anomalyLogs()).toHaveLength(1);
    expect(anomalyLogs()[0][1]).toMatchObject({ ecart: 2, restaurants: 2 });
  });

  it('formule sans stock : ses ventes ne sont pas deduites par conception, son ecart reste signale', async () => {
    mockTenantsIn.mockResolvedValue({
      data: [formule('S', 'starter'), formule('P', 'pro')],
      error: null,
    });
    mockRpc.mockResolvedValue({
      data: [
        { tenant_id: 'S', anomalie: 'vente_non_deduite', objet: 'cmd-s', valeur: 1 },
        { tenant_id: 'S', anomalie: 'ecart', objet: 'ing-s', valeur: 1 },
        { tenant_id: 'P', anomalie: 'vente_non_deduite', objet: 'cmd-p', valeur: 1 },
      ],
      error: null,
    });
    const { GET } = await import('@/app/api/cron/stock-verification/route');
    const response = await GET(request('Bearer test-cron-secret'));

    expect(await response.json()).toEqual({
      success: true,
      ecart: 1,
      vente_non_deduite: 1,
      annulation_sans_retour: 0,
      restaurants: 2,
      rattrapees: 0,
    });
    // Une seule lecture, pour les seuls restaurants qui ont une vente signalee.
    expect(mockTenantsIn).toHaveBeenCalledTimes(1);
    expect(mockTenantsIn).toHaveBeenCalledWith('id', ['S', 'P']);
  });

  it('formules illisibles : la tache echoue (500) au lieu d ecarter des alertes sans bruit', async () => {
    mockRpc.mockResolvedValue({
      data: [{ tenant_id: 'A', anomalie: 'vente_non_deduite', objet: 'cmd-1', valeur: 1 }],
      error: null,
    });
    mockTenantsIn.mockResolvedValue({ data: null, error: { message: 'boom' } });
    const { GET } = await import('@/app/api/cron/stock-verification/route');
    expect((await GET(request('Bearer test-cron-secret'))).status).toBe(500);
  });

  it('erreur de la base : 500, donc passage en erreur dans le moniteur', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    const { GET } = await import('@/app/api/cron/stock-verification/route');
    expect((await GET(request('Bearer test-cron-secret'))).status).toBe(500);
  });
});
