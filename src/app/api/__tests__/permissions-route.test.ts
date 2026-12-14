import { describe, it, expect, vi, beforeEach } from 'vitest';

// Coupure du restaurant (A-02): la garde est simulee ici, ses refus sont testes
// dans tenant-lock-routes.test.ts.
vi.mock('@/lib/billing/tenant-lock-response', () => ({
  tenantLockResponse: vi.fn(async () => null),
}));

// ---------------------------------------------------------------------------
// Hoisted mocks - vi.hoisted ensures these are available inside vi.mock factories
// ---------------------------------------------------------------------------

const {
  mockCheck,
  mockGetClientIp,
  mockVerifyOrigin,
  mockGetUser,
  mockGetTenant,
  mockGetHeader,
  mockFrom,
  mockLoggerError,
} = vi.hoisted(() => ({
  mockCheck: vi.fn(),
  mockGetClientIp: vi.fn(),
  mockVerifyOrigin: vi.fn(),
  mockGetUser: vi.fn(),
  mockGetTenant: vi.fn(),
  mockGetHeader: vi.fn(),
  mockFrom: vi.fn(),
  mockLoggerError: vi.fn(),
}));

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

vi.mock('@/lib/rate-limit', () => ({
  permissionLimiter: { check: mockCheck },
  getClientIp: mockGetClientIp,
}));

vi.mock('@/lib/csrf', () => ({
  verifyOrigin: mockVerifyOrigin,
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: { getUser: mockGetUser },
      from: mockFrom,
    }),
  ),
}));

vi.mock('@/lib/cache', () => ({
  getTenant: mockGetTenant,
}));

vi.mock('next/headers', () => ({
  headers: vi.fn(() => Promise.resolve({ get: mockGetHeader })),
}));

vi.mock('@/lib/logger', () => ({
  logger: {
    error: mockLoggerError,
    warn: vi.fn(),
    info: vi.fn(),
  },
}));

// Import the route handlers AFTER mocks are set up
import { PUT, DELETE } from '@/app/api/permissions/route';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const USER_ID = 'user-1';
const SLUG_TENANT_ID = 'tenant-A';
const OTHER_TENANT_ID = 'tenant-B';

// The poste editor (PermissionsClient) sends ONLY the overrides that differ from
// the poste defaults, never a complete map. The happy path must use that shape.
function buildPutRequest(
  permissions: Record<string, unknown> = { 'orders.take': true },
  poste: string = 'cashier',
): Request {
  return new Request('http://localhost/api/permissions', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ poste, permissions }),
  });
}

function buildDeleteRequest(poste: string = 'cashier'): Request {
  return new Request('http://localhost/api/permissions', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ poste }),
  });
}

type MemberRow = { id?: string; tenant_id: string; postes: string[] };

/**
 * Builds a chainable admin_users query stub for verifyOwner. `eqCalls` captures
 * every .eq(column, value) so tests can assert the tenant scoping. Like the real
 * query, `.contains('postes', [...])` FILTERS: `.maybeSingle()` resolves to the
 * member row only if it carries every requested poste, so a manager row yields
 * null when the route asks for the owner poste (and would NOT if the route
 * dropped that filter).
 */
function buildAdminUsersChain(eqCalls: Array<[string, unknown]>, memberRow: MemberRow | null) {
  let requiredPostes: string[] = [];
  const chain = {
    select: vi.fn(() => chain),
    is: vi.fn(() => chain),
    eq: vi.fn((column: string, value: unknown) => {
      eqCalls.push([column, value]);
      return chain;
    }),
    contains: vi.fn((column: string, value: string[]) => {
      if (column === 'postes') requiredPostes = value;
      return chain;
    }),
    maybeSingle: vi.fn(() =>
      Promise.resolve({
        data:
          memberRow && requiredPostes.every((p) => memberRow.postes.includes(p)) ? memberRow : null,
      }),
    ),
  };
  return chain;
}

/**
 * Builds a poste_permissions stub for the happy-path write. upsert resolves
 * directly; delete().eq().eq() returns a thenable so the final await yields
 * { error: null } regardless of how many .eq() calls are chained.
 */
function buildPostePermissionsChain() {
  const deleteChain = {
    eq: vi.fn(() => deleteChain),
    then: (resolve: (value: { error: null }) => unknown) => resolve({ error: null }),
  };
  const chain = {
    upsert: vi.fn(() => Promise.resolve({ error: null })),
    delete: vi.fn(() => deleteChain),
  };
  return { chain, deleteChain };
}

function setupAllowed(): void {
  mockVerifyOrigin.mockReturnValue(null);
  mockCheck.mockResolvedValue({ success: true });
  mockGetClientIp.mockReturnValue('127.0.0.1');
  mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('permissions API route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // 1. Missing x-tenant-slug -> 400
  it('PUT returns 400 when x-tenant-slug header is absent', async () => {
    setupAllowed();
    mockGetHeader.mockReturnValue(null);

    const res = await PUT(buildPutRequest());

    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe('Tenant introuvable');
    expect(mockGetTenant).not.toHaveBeenCalled();
  });

  it('DELETE returns 400 when x-tenant-slug header is absent', async () => {
    setupAllowed();
    mockGetHeader.mockReturnValue(null);

    const res = await DELETE(buildDeleteRequest());

    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe('Tenant introuvable');
  });

  // 2. Tenant resolved but caller is not an active owner of it -> 403
  it('PUT returns 403 when caller is not an active owner of the resolved tenant', async () => {
    setupAllowed();
    mockGetHeader.mockReturnValue('restaurant-a');
    mockGetTenant.mockResolvedValue({ id: SLUG_TENANT_ID });

    const eqCalls: Array<[string, unknown]> = [];
    const chain = buildAdminUsersChain(eqCalls, null);
    mockFrom.mockReturnValue(chain);

    const res = await PUT(buildPutRequest());

    expect(res.status).toBe(403);
    expect(chain.contains).toHaveBeenCalledWith('postes', ['owner']);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe('Accès refusé');
    // The ownership lookup must be scoped to the resolved tenant id.
    expect(eqCalls).toContainEqual(['tenant_id', SLUG_TENANT_ID]);
    expect(eqCalls).toContainEqual(['user_id', USER_ID]);
    expect(eqCalls).toContainEqual(['is_active', true]);
  });

  // 3. Owner of a DIFFERENT tenant than the resolved slug -> 403.
  // The query is filtered by .eq('tenant_id', SLUG_TENANT_ID), so an owner row
  // that only exists for OTHER_TENANT_ID yields no match -> maybeSingle null.
  it('DELETE returns 403 for an owner of a different tenant (cross-tenant scoping)', async () => {
    setupAllowed();
    mockGetHeader.mockReturnValue('restaurant-a');
    mockGetTenant.mockResolvedValue({ id: SLUG_TENANT_ID });

    const eqCalls: Array<[string, unknown]> = [];
    // Caller owns OTHER_TENANT_ID, but the scoped query targets SLUG_TENANT_ID.
    mockFrom.mockReturnValue(buildAdminUsersChain(eqCalls, null));

    const res = await DELETE(buildDeleteRequest());

    expect(res.status).toBe(403);
    expect(eqCalls).toContainEqual(['tenant_id', SLUG_TENANT_ID]);
    expect(eqCalls).not.toContainEqual(['tenant_id', OTHER_TENANT_ID]);
  });

  // 4. Happy path - owner of the resolved tenant proceeds (PUT upsert).
  it('PUT proceeds for the active owner of the resolved tenant', async () => {
    setupAllowed();
    mockGetHeader.mockReturnValue('restaurant-a');
    mockGetTenant.mockResolvedValue({ id: SLUG_TENANT_ID });

    const eqCalls: Array<[string, unknown]> = [];
    const adminUsersChain = buildAdminUsersChain(eqCalls, {
      id: 'membership-A',
      tenant_id: SLUG_TENANT_ID,
      postes: ['owner'],
    });
    const { chain: postePermissionsChain } = buildPostePermissionsChain();
    mockFrom.mockImplementation((table: string) =>
      table === 'admin_users' ? adminUsersChain : postePermissionsChain,
    );

    const res = await PUT(buildPutRequest());

    expect(res.status).toBe(200);
    const json = (await res.json()) as { success: boolean };
    expect(json.success).toBe(true);
    expect(eqCalls).toContainEqual(['tenant_id', SLUG_TENANT_ID]);
    expect(postePermissionsChain.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ tenant_id: SLUG_TENANT_ID, poste: 'cashier' }),
      expect.objectContaining({ onConflict: 'tenant_id,poste' }),
    );
  });

  // Groupe C2 (entrees qui ne passent pas par getAuthenticatedUser): une session
  // ouverte par un lien "mot de passe oublie" (drapeau serveur password_step) est
  // refusee, meme pour le proprietaire. Temoin: sans drapeau, la meme requete passe.
  it.each(['recovery', 'activation'])(
    'PUT et DELETE refusent une session au drapeau password_step=%s (403, rien ecrit)',
    async (step) => {
      setupAllowed();
      mockGetUser.mockResolvedValue({
        data: { user: { id: USER_ID, app_metadata: { password_step: step } } },
        error: null,
      });
      mockGetHeader.mockReturnValue('restaurant-a');
      mockGetTenant.mockResolvedValue({ id: SLUG_TENANT_ID });
      const adminUsersChain = buildAdminUsersChain([], {
        id: 'membership-A',
        tenant_id: SLUG_TENANT_ID,
        postes: ['owner'],
      });
      const { chain: postePermissionsChain } = buildPostePermissionsChain();
      mockFrom.mockImplementation((table: string) =>
        table === 'admin_users' ? adminUsersChain : postePermissionsChain,
      );

      expect((await PUT(buildPutRequest())).status).toBe(403);
      expect((await DELETE(buildDeleteRequest())).status).toBe(403);
      expect(postePermissionsChain.upsert).not.toHaveBeenCalled();
      expect(postePermissionsChain.delete).not.toHaveBeenCalled();

      // Temoin: drapeau retire apres le changement de mot de passe, acces normal.
      mockGetUser.mockResolvedValue({
        data: { user: { id: USER_ID, app_metadata: {} } },
        error: null,
      });
      expect((await PUT(buildPutRequest())).status).toBe(200);
    },
  );

  // 3b. TEMOIN NEGATIF: un gerant (membre vivant, tous droits sauf facturation) ne
  // regle pas les postes: seul le proprietaire. Meme requete que l'ecriture du
  // proprietaire, resultat oppose, et rien n'est ecrit.
  it.each(['manager', 'cashier', 'chef'])(
    'PUT et DELETE refusent le poste %s (403, rien ecrit)',
    async (poste) => {
      setupAllowed();
      mockGetHeader.mockReturnValue('restaurant-a');
      mockGetTenant.mockResolvedValue({ id: SLUG_TENANT_ID });
      const adminUsersChain = buildAdminUsersChain([], {
        id: 'membership-X',
        tenant_id: SLUG_TENANT_ID,
        postes: [poste],
      });
      const { chain: postePermissionsChain } = buildPostePermissionsChain();
      mockFrom.mockImplementation((table: string) =>
        table === 'admin_users' ? adminUsersChain : postePermissionsChain,
      );

      expect((await PUT(buildPutRequest())).status).toBe(403);
      expect((await DELETE(buildDeleteRequest())).status).toBe(403);
      expect(postePermissionsChain.upsert).not.toHaveBeenCalled();
      expect(postePermissionsChain.delete).not.toHaveBeenCalled();
    },
  );

  it('PUT et DELETE refusent owner et un poste inconnu au schema (400, aucune lecture)', async () => {
    setupAllowed();
    mockGetHeader.mockReturnValue('restaurant-a');
    mockGetTenant.mockResolvedValue({ id: SLUG_TENANT_ID });

    expect((await PUT(buildPutRequest({ 'orders.take': true }, 'owner'))).status).toBe(400);
    expect((await PUT(buildPutRequest({ 'orders.take': true }, 'admin'))).status).toBe(400);
    expect((await DELETE(buildDeleteRequest('owner'))).status).toBe(400);
    expect((await DELETE(buildDeleteRequest('inconnu'))).status).toBe(400);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  // 4a. The owner toggles a single permission: the partial map is stored as is.
  it('PUT accepts a partial map of overrides and stores it unchanged', async () => {
    setupAllowed();
    mockGetHeader.mockReturnValue('restaurant-a');
    mockGetTenant.mockResolvedValue({ id: SLUG_TENANT_ID });

    const eqCalls: Array<[string, unknown]> = [];
    const adminUsersChain = buildAdminUsersChain(eqCalls, {
      id: 'membership-A',
      tenant_id: SLUG_TENANT_ID,
      postes: ['owner'],
    });
    const { chain: postePermissionsChain } = buildPostePermissionsChain();
    mockFrom.mockImplementation((table: string) =>
      table === 'admin_users' ? adminUsersChain : postePermissionsChain,
    );

    const res = await PUT(buildPutRequest({ 'orders.pay': false }));

    expect(res.status).toBe(200);
    expect(postePermissionsChain.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ permissions: { 'orders.pay': false } }),
      expect.anything(),
    );
  });

  it('PUT rejects an unknown permission code and an empty map', async () => {
    setupAllowed();
    mockGetHeader.mockReturnValue('restaurant-a');
    mockGetTenant.mockResolvedValue({ id: SLUG_TENANT_ID });

    expect((await PUT(buildPutRequest({ 'orders.everything': true }))).status).toBe(400);
    expect((await PUT(buildPutRequest({}))).status).toBe(400);
    expect((await PUT(buildPutRequest({ 'orders.take': 'yes' }))).status).toBe(400);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  // 4b. Regression guard: updated_by must be the actor's admin_users.id (the
  // membership PK), NEVER the auth user id. poste_permissions.updated_by is a FK
  // to admin_users(id); writing user.id (== admin_users.user_id) caused FK
  // violations / wrong-actor records - the same ID-space bug fixed in invitations.
  it('PUT writes updated_by as the actor admin_users.id, never the auth user id', async () => {
    setupAllowed();
    mockGetHeader.mockReturnValue('restaurant-a');
    mockGetTenant.mockResolvedValue({ id: SLUG_TENANT_ID });

    const eqCalls: Array<[string, unknown]> = [];
    const adminUsersChain = buildAdminUsersChain(eqCalls, {
      id: 'membership-A',
      tenant_id: SLUG_TENANT_ID,
      postes: ['owner'],
    });
    const { chain: postePermissionsChain } = buildPostePermissionsChain();
    mockFrom.mockImplementation((table: string) =>
      table === 'admin_users' ? adminUsersChain : postePermissionsChain,
    );

    const res = await PUT(buildPutRequest());

    expect(res.status).toBe(200);
    expect(postePermissionsChain.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ updated_by: 'membership-A' }),
      expect.anything(),
    );
    expect(postePermissionsChain.upsert).not.toHaveBeenCalledWith(
      expect.objectContaining({ updated_by: USER_ID }),
      expect.anything(),
    );
  });

  // 5. Happy path - owner of the resolved tenant proceeds (DELETE).
  it('DELETE proceeds for the active owner of the resolved tenant', async () => {
    setupAllowed();
    mockGetHeader.mockReturnValue('restaurant-a');
    mockGetTenant.mockResolvedValue({ id: SLUG_TENANT_ID });

    const eqCalls: Array<[string, unknown]> = [];
    const adminUsersChain = buildAdminUsersChain(eqCalls, {
      tenant_id: SLUG_TENANT_ID,
      postes: ['owner'],
    });
    const { chain: postePermissionsChain, deleteChain } = buildPostePermissionsChain();
    mockFrom.mockImplementation((table: string) =>
      table === 'admin_users' ? adminUsersChain : postePermissionsChain,
    );

    const res = await DELETE(buildDeleteRequest());

    expect(res.status).toBe(200);
    const json = (await res.json()) as { success: boolean };
    expect(json.success).toBe(true);
    expect(eqCalls).toContainEqual(['tenant_id', SLUG_TENANT_ID]);
    expect(postePermissionsChain.delete).toHaveBeenCalled();
    expect(deleteChain.eq).toHaveBeenCalledWith('tenant_id', SLUG_TENANT_ID);
  });
});
