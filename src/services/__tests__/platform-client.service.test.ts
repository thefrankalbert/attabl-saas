import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('../slug.service', () => ({
  createSlugService: () => ({ generateUniqueSlug: async () => 'le-jardin' }),
}));
// Le service d'e-mail reel n'est jamais appele: les envois sont injectes.
vi.mock('../email.service', () => ({
  sendClientActivationEmail: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  sendWelcomeConfirmationEmail: vi.fn(),
}));

import {
  ACTIVATION_DRAFT_STEP,
  createPlatformClientService,
  loadPendingActivations,
} from '../platform-client.service';
import { onboardingSaveSchema } from '@/lib/validations/onboarding.schema';
import { oldStepToPhaseScreen } from '@/components/onboarding/onboarding-steps';
import { ServiceError } from '../errors';
import { ACTIVATION_TOKEN_TTL_MS, signActivationToken } from '@/lib/auth/activation-token';
import { signPayload } from '@/lib/auth/signed-payload';
import type { CreateClientInput } from '@/lib/validations/platform-client.schema';

const NOW = Date.UTC(2026, 11, 14, 9, 0, 0);
const ORIGINAL = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TENANT = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const ACTOR = { userId: 'super-1', email: 'ops@attabl.com' };

const INPUT: CreateClientInput = {
  restaurantName: 'Le Jardin',
  ownerName: 'Awa Traore',
  email: 'awa@jardin.test',
  phone: '+226 70 00 00 00',
  country: 'Burkina Faso',
  city: 'Ouagadougou',
  currency: 'XOF',
  plan: 'pro',
};

type Op = { table: string; calls: unknown[][] };

/** Faux client service_role: chaque `from()` retient sa chaine d'appels. */
function fakeAdmin(
  opts: {
    tables?: Record<string, { data: unknown; error: unknown }>;
    rpcError?: { message: string } | null;
  } = {},
) {
  const ops: Op[] = [];
  const authUser: { email_confirmed_at: string | null; app_metadata: Record<string, unknown> } = {
    email_confirmed_at: null,
    app_metadata: {},
  };
  const auth = {
    createUser: vi.fn(async () => ({ data: { user: { id: USER } }, error: null })),
    deleteUser: vi.fn(async () => ({ data: null, error: null })),
    updateUserById: vi.fn(
      async (_id: string, attrs: { app_metadata?: Record<string, unknown> }) => {
        Object.assign(authUser.app_metadata, attrs.app_metadata ?? {});
        return { data: { user: {} }, error: null };
      },
    ),
    getUserById: vi.fn(async () => ({
      data: { user: { id: USER, email: INPUT.email, ...authUser } },
      error: null,
    })),
    generateLink: vi.fn(async () => ({
      data: { properties: { hashed_token: 'hash-123' }, user: {} },
      error: null as unknown,
    })),
  };
  const rpc = vi.fn(async () =>
    opts.rpcError
      ? { data: null, error: opts.rpcError }
      : { data: { tenantId: TENANT, slug: 'le-jardin' }, error: null },
  );
  const client = {
    auth: { admin: auth },
    rpc,
    from(table: string) {
      const op: Op = { table, calls: [] };
      ops.push(op);
      const result = opts.tables?.[table] ?? { data: null, error: null };
      const chain: Record<string, unknown> = {};
      for (const m of [
        'select',
        'insert',
        'update',
        'upsert',
        'eq',
        'in',
        'contains',
        'order',
        'limit',
      ]) {
        chain[m] = (...args: unknown[]) => {
          op.calls.push([m, ...args]);
          return chain;
        };
      }
      chain.maybeSingle = async () => result;
      chain.then = (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok);
      return chain;
    },
  } as unknown as SupabaseClient;
  return { client, auth, rpc, ops, authUser };
}

function service(
  admin: SupabaseClient,
  sent: { activation?: () => Promise<boolean>; recovery?: () => Promise<boolean> } = {},
) {
  return createPlatformClientService(admin, {
    sendActivationEmail: sent.activation ?? vi.fn(async () => true),
    sendRecoveryEmail: sent.recovery ?? vi.fn(async () => true),
    now: () => NOW,
  });
}

beforeEach(() => {
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-secret-key';
});
afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  else process.env.SUPABASE_SERVICE_ROLE_KEY = ORIGINAL;
});

describe('createClient', () => {
  it('cree le compte SANS mot de passe, le restaurant, le lien #t= et le journal', async () => {
    const fake = fakeAdmin();
    const sendActivation = vi.fn(async () => true);
    const res = await service(fake.client, { activation: sendActivation }).createClient(
      INPUT,
      ACTOR,
    );

    const created = (fake.auth.createUser.mock.calls[0] as unknown[])[0] as Record<string, unknown>;
    expect(created).toEqual({
      email: INPUT.email,
      email_confirm: false,
      user_metadata: { full_name: INPUT.ownerName },
    });
    expect(created).not.toHaveProperty('password');

    // R4: notre usage de completeOAuthSignup -> RPC provision_signup_tenant, bon plan.
    expect(fake.rpc).toHaveBeenCalledWith(
      'provision_signup_tenant',
      expect.objectContaining({
        p_user_id: USER,
        p_email: INPUT.email,
        p_plan: 'pro',
        p_name: 'Le Jardin',
      }),
    );

    const tenantUpdate = fake.ops.find((o) => o.table === 'tenants')!;
    expect(tenantUpdate.calls).toContainEqual(['eq', 'id', TENANT]);
    expect(tenantUpdate.calls[0]).toEqual([
      'update',
      expect.objectContaining({
        city: 'Ouagadougou',
        country: 'Burkina Faso',
        timezone: 'Africa/Ouagadougou',
        currency: 'XOF',
        supported_currencies: ['XOF'],
      }),
    ]);
    const ownerUpdate = fake.ops.find((o) => o.table === 'admin_users')!;
    expect(ownerUpdate.calls).toContainEqual(['eq', 'tenant_id', TENANT]);
    expect(ownerUpdate.calls).toContainEqual(['eq', 'user_id', USER]);

    expect(typeof fake.authUser.app_metadata.activation_nonce).toBe('string');
    expect(res.activationUrl).toMatch(/^https:\/\/attabl\.com\/auth\/activation#t=[\w-]+\.[\w-]+$/);
    expect(res.activationUrl).not.toContain('?');
    expect(sendActivation).toHaveBeenCalledWith(INPUT.email, {
      restaurantName: 'Le Jardin',
      activationUrl: res.activationUrl,
    });
    expect(res.emailDelivered).toBe(true);

    const audit = fake.ops.find((o) => o.table === 'platform_audit_log')!;
    const row = audit.calls[0][1] as Record<string, unknown>;
    expect(row).toMatchObject({
      action: 'create_client',
      target_id: TENANT,
      actor_user_id: 'super-1',
    });
    // Jamais le jeton dans le journal.
    const token = res.activationUrl!.split('#t=')[1];
    expect(JSON.stringify(row)).not.toContain(token);
  });

  it('brouillon d onboarding: etape 1 (contrainte 1 a 6), pays et devise du super admin', async () => {
    const fake = fakeAdmin();
    const res = await service(fake.client).createClient(
      { ...INPUT, country: 'Cameroun', currency: 'XAF' },
      ACTOR,
    );
    const progress = fake.ops.find((o) => o.table === 'onboarding_progress')!;
    expect(progress.calls[0]).toEqual([
      'upsert',
      {
        tenant_id: TENANT,
        step: 1,
        completed: false,
        draft: {
          city: 'Ouagadougou',
          country: 'Cameroun',
          countryConfirmed: true,
          currency: 'XAF',
          phone: INPUT.phone,
          _phase: 0,
          _subScreen: 0,
        },
      },
      { onConflict: 'tenant_id' },
    ]);
    expect(res.prefillSaved).toBe(true);
  });

  it('le gerant voit le meme ecran d entree qu une inscription ordinaire (accueil)', () => {
    // Inscription ordinaire: pas de ligne = etape 0. Le brouillon porte cette position.
    expect(oldStepToPhaseScreen(0)).toEqual({ phase: 0, subScreen: 0 });
    // Temoin: l'etape seule (1) aurait saute l'accueil.
    expect(oldStepToPhaseScreen(ACTIVATION_DRAFT_STEP)).not.toEqual(oldStepToPhaseScreen(0));
  });

  it('garde partagee avec l onboarding: 0 et 99 refuses, l etape utilisee acceptee', () => {
    // Meme bornes que la contrainte CHECK onboarding_progress_step_check (1..6).
    expect(onboardingSaveSchema.safeParse({ step: ACTIVATION_DRAFT_STEP, data: {} }).success).toBe(
      true,
    );
    expect(onboardingSaveSchema.safeParse({ step: 0, data: {} }).success).toBe(false);
    expect(onboardingSaveSchema.safeParse({ step: 99, data: {} }).success).toBe(false);
  });

  it('brouillon refuse par la base: le super admin est averti (prefillSaved faux)', async () => {
    const fake = fakeAdmin({
      tables: {
        onboarding_progress: {
          data: null,
          error: { code: '23514', message: 'violates check constraint' },
        },
      },
    });
    const res = await service(fake.client).createClient(INPUT, ACTOR);
    expect(res.prefillSaved).toBe(false);
    const audit = fake.ops.find((o) => o.table === 'platform_audit_log')!;
    expect(audit.calls[0][1]).toMatchObject({ metadata: { prefillSaved: false } });
  });

  it('journal create_client non ecrit: le super admin est averti (auditSaved faux)', async () => {
    const fake = fakeAdmin({
      tables: { platform_audit_log: { data: null, error: { message: 'insert failed' } } },
    });
    const res = await service(fake.client).createClient(INPUT, ACTOR);
    expect(res.auditSaved).toBe(false);
    // Temoin: le lien reste rendu, a envoyer tout de suite par WhatsApp.
    expect(res.activationUrl).toContain('#t=');
  });

  it('adresse existante: rien n est cree, la RPC n est jamais appelee', async () => {
    const fake = fakeAdmin();
    fake.auth.createUser.mockResolvedValueOnce({
      data: { user: null },
      error: { code: 'email_exists', status: 422, message: 'already registered' },
    } as never);
    await expect(service(fake.client).createClient(INPUT, ACTOR)).rejects.toMatchObject({
      message: 'EMAIL_ALREADY_REGISTERED',
    });
    expect(fake.rpc).not.toHaveBeenCalled();
    expect(fake.auth.deleteUser).not.toHaveBeenCalled();
    expect(fake.ops).toHaveLength(0);
  });

  it('echec de la RPC: le compte cree (et lui seul) est supprime', async () => {
    const fake = fakeAdmin({ rpcError: { message: 'boom' } });
    await expect(service(fake.client).createClient(INPUT, ACTOR)).rejects.toBeInstanceOf(
      ServiceError,
    );
    expect(fake.auth.deleteUser).toHaveBeenCalledTimes(1);
    expect(fake.auth.deleteUser).toHaveBeenCalledWith(USER);
    expect(fake.auth.updateUserById).not.toHaveBeenCalled();
  });

  it('restaurant gele (essai deja consomme): annonce au super admin', async () => {
    const fake = fakeAdmin({
      tables: { tenants: { data: { subscription_status: 'frozen' }, error: null } },
    });
    const res = await service(fake.client).createClient(INPUT, ACTOR);
    expect(res.frozen).toBe(true);
  });

  it('e-mail non parti: le lien reste disponible pour WhatsApp', async () => {
    const fake = fakeAdmin();
    const res = await service(fake.client, { activation: vi.fn(async () => false) }).createClient(
      INPUT,
      ACTOR,
    );
    expect(res.emailDelivered).toBe(false);
    expect(res.activationUrl).toContain('#t=');
  });
});

describe('prepareActivation', () => {
  async function issued() {
    const fake = fakeAdmin();
    const res = await service(fake.client).createClient(INPUT, ACTOR);
    return { fake, token: res.activationUrl!.split('#t=')[1] };
  }

  it('jeton valide + bon nonce: jeton Supabase invite', async () => {
    const { fake, token } = await issued();
    const out = await service(fake.client).prepareActivation(token);
    expect(out).toEqual({ ok: true, userId: USER, email: INPUT.email, tokenHash: 'hash-123' });
    expect(fake.auth.generateLink).toHaveBeenCalledWith({ type: 'invite', email: INPUT.email });
  });

  it('lien remplace (renvoi): l ancien jeton est refuse, le nouveau passe', async () => {
    const fake = fakeAdmin({
      tables: {
        platform_audit_log: { data: { metadata: { ownerUserId: USER } }, error: null },
        tenants: { data: { name: 'Le Jardin' }, error: null },
      },
    });
    const created = await service(fake.client).createClient(INPUT, ACTOR);
    const token = created.activationUrl!.split('#t=')[1];

    const resent = await service(fake.client).resendActivation(TENANT, ACTOR);
    expect(resent.mode).toBe('activation');
    const newToken = resent.activationUrl!.split('#t=')[1];
    expect(newToken).not.toBe(token);

    expect(await service(fake.client).prepareActivation(token)).toEqual({
      ok: false,
      reason: 'LIEN_REMPLACE',
    });
    expect((await service(fake.client).prepareActivation(newToken)).ok).toBe(true);
  });

  it('compte deja confirme (lien rejoue): DEJA_ACTIVE, aucun jeton Supabase', async () => {
    const { fake, token } = await issued();
    fake.authUser.email_confirmed_at = '2026-12-14T09:01:00Z';
    expect(await service(fake.client).prepareActivation(token)).toEqual({
      ok: false,
      reason: 'DEJA_ACTIVE',
    });
    expect(fake.auth.generateLink).not.toHaveBeenCalled();
  });

  it('GoTrue refuse invite (email_exists): DEJA_ACTIVE', async () => {
    const { fake, token } = await issued();
    fake.auth.generateLink.mockResolvedValueOnce({
      data: { properties: null, user: null },
      error: { code: 'email_exists', status: 422, message: 'already registered' },
    } as never);
    expect(await service(fake.client).prepareActivation(token)).toEqual({
      ok: false,
      reason: 'DEJA_ACTIVE',
    });
  });

  it('lien expire (7 jours + 1 s) et lien altere: meme reponse LIEN_INVALIDE', async () => {
    const { fake, token } = await issued();
    const later = createPlatformClientService(fake.client, {
      now: () => NOW + ACTIVATION_TOKEN_TTL_MS + 1000,
    });
    expect(await later.prepareActivation(token)).toEqual({ ok: false, reason: 'LIEN_INVALIDE' });
    const altered = `${token.slice(0, -3)}abc`;
    expect(await service(fake.client).prepareActivation(altered)).toEqual({
      ok: false,
      reason: 'LIEN_INVALIDE',
    });
    expect(fake.auth.generateLink).not.toHaveBeenCalled();
  });

  it('jeton d un autre usage (autre etiquette): LIEN_INVALIDE', async () => {
    const { fake } = await issued();
    expect(
      await service(fake.client).prepareActivation(
        signPayload('attabl:autre-usage:v1:', { userId: USER }, 60_000, NOW),
      ),
    ).toEqual({
      ok: false,
      reason: 'LIEN_INVALIDE',
    });
    // Temoin: un jeton d'activation correctement signe mais nonce inconnu.
    expect(
      await service(fake.client).prepareActivation(signActivationToken(USER, 'autre', NOW)),
    ).toEqual({ ok: false, reason: 'LIEN_REMPLACE' });
  });
});

describe('finishActivation', () => {
  it('efface le nonce et journalise client_activated', async () => {
    const fake = fakeAdmin({
      tables: { admin_users: { data: { tenant_id: TENANT }, error: null } },
    });
    fake.authUser.app_metadata.activation_nonce = 'n-1';
    await service(fake.client).finishActivation(USER, INPUT.email, {
      ipAddress: '203.0.113.7',
      userAgent: 'Mozilla/5.0 Test',
    });
    expect(fake.auth.updateUserById).toHaveBeenCalledWith(USER, {
      app_metadata: { activation_nonce: null },
    });
    const audit = fake.ops.find((o) => o.table === 'platform_audit_log')!;
    expect(audit.calls[0][1]).toMatchObject({
      action: 'client_activated',
      actor_user_id: USER,
      target_id: TENANT,
      // Memes champs que user_sessions: qui a active se lit apres coup.
      metadata: { ownerUserId: USER, ip_address: '203.0.113.7', user_agent: 'Mozilla/5.0 Test' },
    });
  });
});

describe('activationAccount', () => {
  it('adresse masquee et nom du restaurant du gerant', async () => {
    const fake = fakeAdmin({
      tables: { admin_users: { data: { tenant: { name: 'Le Jardin' } }, error: null } },
    });
    expect(await service(fake.client).activationAccount(USER, INPUT.email)).toEqual({
      maskedEmail: 'a***@jardin.test',
      restaurantName: 'Le Jardin',
    });
  });
});

describe('resendActivation', () => {
  it('restaurant supprime (corbeille): refus NOT_FOUND, aucun lien ne part', async () => {
    const fake = fakeAdmin({
      tables: {
        platform_audit_log: { data: { metadata: { ownerUserId: USER } }, error: null },
        tenants: { data: { name: 'Le Jardin', deleted_at: '2026-12-14T08:00:00Z' }, error: null },
      },
    });
    const sendActivation = vi.fn(async () => true);
    await expect(
      service(fake.client, { activation: sendActivation }).resendActivation(TENANT, ACTOR),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(sendActivation).not.toHaveBeenCalled();
    expect(fake.auth.updateUserById).not.toHaveBeenCalled();
    expect(fake.auth.generateLink).not.toHaveBeenCalled();
  });

  it('restaurant hors console (pas de ligne create_client): refuse, rien n est envoye', async () => {
    const fake = fakeAdmin();
    const sendActivation = vi.fn(async () => true);
    await expect(
      service(fake.client, { activation: sendActivation }).resendActivation(TENANT, ACTOR),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(sendActivation).not.toHaveBeenCalled();
    expect(fake.auth.updateUserById).not.toHaveBeenCalled();
  });

  it('compte deja active: lien de recuperation, aucun lien rendu au super admin', async () => {
    const fake = fakeAdmin({
      tables: {
        platform_audit_log: { data: { metadata: { ownerUserId: USER } }, error: null },
        tenants: { data: { name: 'Le Jardin' }, error: null },
      },
    });
    fake.authUser.email_confirmed_at = '2026-12-14T09:01:00Z';
    const recovery = vi.fn(async () => true);
    const res = await service(fake.client, { recovery }).resendActivation(TENANT, ACTOR);
    expect(res).toEqual({ mode: 'recovery', emailDelivered: true, activationUrl: null });
    expect(fake.auth.generateLink).toHaveBeenCalledWith({ type: 'recovery', email: INPUT.email });
    expect(recovery).toHaveBeenCalled();
  });
});

describe('loadPendingActivations', () => {
  const row = (action: string, target: string, owner: string, at: string) => ({
    action,
    target_id: target,
    metadata: { ownerUserId: owner },
    created_at: at,
  });

  it('ecarte les actives par le journal, verifie le reste, date du dernier lien', async () => {
    const OTHER = '33333333-3333-4333-8333-333333333333';
    const DONE = '44444444-4444-4444-8444-444444444444';
    const fake = fakeAdmin({
      tables: {
        platform_audit_log: {
          data: [
            row('resend_activation', TENANT, USER, '2026-12-14T10:00:00Z'),
            row('client_activated', DONE, 'u-done', '2026-12-13T12:00:00Z'),
            row('create_client', TENANT, USER, '2026-12-13T10:00:00Z'),
            row('create_client', OTHER, 'confirme', '2026-12-12T10:00:00Z'),
            row('create_client', DONE, 'u-done', '2026-12-11T10:00:00Z'),
          ],
          error: null,
        },
      },
    });
    fake.auth.getUserById.mockImplementation((async (id: string) => ({
      data: { user: { id, email: 'x@y.z', email_confirmed_at: id === 'confirme' ? 'x' : null } },
      error: null,
    })) as never);
    expect(await loadPendingActivations(fake.client)).toEqual({
      pending: { [TENANT]: '2026-12-14T10:00:00Z' },
      truncated: false,
    });
    // Le restaurant deja active n'est meme pas lu dans Auth.
    expect(fake.auth.getUserById).not.toHaveBeenCalledWith('u-done');
    expect(fake.auth.getUserById).toHaveBeenCalledTimes(2);
  });

  it('au-dela de 20: 20 comptes lus au plus, 5 a la fois, et `truncated`', async () => {
    const rows = Array.from({ length: 25 }, (_, i) =>
      row(
        'create_client',
        `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
        `u-${i}`,
        `2026-12-${String(30 - i).padStart(2, '0')}T10:00:00Z`,
      ),
    );
    const fake = fakeAdmin({ tables: { platform_audit_log: { data: rows, error: null } } });
    let inFlight = 0;
    let peak = 0;
    fake.auth.getUserById.mockImplementation((async (id: string) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 1));
      inFlight--;
      return { data: { user: { id, email_confirmed_at: null } }, error: null };
    }) as never);
    const res = await loadPendingActivations(fake.client);
    expect(fake.auth.getUserById).toHaveBeenCalledTimes(20);
    expect(peak).toBeLessThanOrEqual(5);
    expect(Object.keys(res.pending)).toHaveLength(20);
    expect(res.truncated).toBe(true);
  });
});
