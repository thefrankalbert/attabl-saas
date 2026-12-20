import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Veille lot 1 bis, F1 : la garde porte sur `tenantId`, les RPC de caisse sur
 * `sessionId` seul. Une session d'un autre restaurant doit etre refusee par
 * l'application, sans qu'aucune RPC d'ecriture ou de lecture ne parte.
 */

vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

class MockAuthError extends Error {
  public readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
const mockGuard = vi.fn();
vi.mock('@/lib/auth/get-session', () => ({
  getAuthenticatedUserForTenant: (...a: unknown[]) => mockGuard(...a),
  AuthError: MockAuthError,
}));

const TENANT_A = '11111111-1111-4111-a111-111111111111';
const TENANT_B = '22222222-2222-4222-a222-222222222222';
const SESSION_A = '33333333-3333-4333-a333-333333333333';
const SESSION_B = '44444444-4444-4444-a444-444444444444';

/** Sessions en base : la RLS et le filtre tenant_id ne rendent que la bonne. */
const SESSIONS: Record<string, string> = { [SESSION_A]: TENANT_A, [SESSION_B]: TENANT_B };

function clientMembre() {
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
    if (fn === 'ma_caisse') {
      // ma_caisse(p_tenant) rend la caisse non cloturee DU restaurant demande.
      const id = Object.keys(SESSIONS).find((s) => SESSIONS[s] === args.p_tenant);
      return { data: { fond_defaut: 0, session: id ? { id, status: 'open' } : null }, error: null };
    }
    return { data: { attendu: 1, compte: 1, ecart: 0 }, error: null };
  });
  const from = vi.fn(() => {
    const filtres: Record<string, unknown> = {};
    const chain: Record<string, unknown> = {};
    chain.select = vi.fn(() => chain);
    chain.eq = vi.fn((col: string, val: unknown) => {
      filtres[col] = val;
      return chain;
    });
    chain.maybeSingle = vi.fn(async () => {
      const id = String(filtres.id);
      const ok = SESSIONS[id] !== undefined && SESSIONS[id] === filtres.tenant_id;
      return { data: ok ? { id } : null, error: null };
    });
    return chain;
  });
  return { rpc, from };
}

describe('caisse : une session d un autre restaurant est refusee (BOLA)', () => {
  let supabase: ReturnType<typeof clientMembre>;
  beforeEach(() => {
    vi.clearAllMocks();
    supabase = clientMembre();
    mockGuard.mockResolvedValue({ supabase, user: { id: 'u-a' } });
  });

  const rpcCaisse = () =>
    supabase.rpc.mock.calls.map((c) => c[0]).filter((fn) => fn !== 'ma_caisse');

  it('actionDeclareCount(A, session de B) : refus, declarer_comptage non appele', async () => {
    const { actionDeclareCount } = await import('../cash-session');
    const r = await actionDeclareCount(TENANT_A, SESSION_B, 100);
    expect(r.success).toBe(false);
    expect(mockGuard).toHaveBeenCalledWith(TENANT_A, expect.anything());
    expect(rpcCaisse()).toEqual([]);
  });

  it('actionRequestRecount(A, session de B) : refus, aucune RPC', async () => {
    const { actionRequestRecount } = await import('../cash-session');
    const r = await actionRequestRecount(TENANT_A, SESSION_B, 'erreur de comptage');
    expect(r.success).toBe(false);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('actionPreviewCash(A, session de B) : refus, aucune RPC', async () => {
    const { actionPreviewCash } = await import('../cash-session');
    const r = await actionPreviewCash(TENANT_A, SESSION_B);
    expect(r.success).toBe(false);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('actionCloseCash(A, session de B) : refus, aucune RPC', async () => {
    const { actionCloseCash } = await import('../cash-session');
    const r = await actionCloseCash({ tenantId: TENANT_A, sessionId: SESSION_B, countedAmount: 0 });
    expect(r.success).toBe(false);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('temoin positif : session de A, les quatre RPC partent avec p_session', async () => {
    const mod = await import('../cash-session');
    expect((await mod.actionDeclareCount(TENANT_A, SESSION_A, 100)).success).toBe(true);
    expect((await mod.actionRequestRecount(TENANT_A, SESSION_A, 'erreur')).success).toBe(true);
    expect((await mod.actionPreviewCash(TENANT_A, SESSION_A)).success).toBe(true);
    expect(
      (await mod.actionCloseCash({ tenantId: TENANT_A, sessionId: SESSION_A, countedAmount: 1 }))
        .success,
    ).toBe(true);
    expect(rpcCaisse()).toEqual([
      'declarer_comptage',
      'refaire_comptage',
      'apercu_caisse',
      'cloturer_caisse',
    ]);
  });
});
