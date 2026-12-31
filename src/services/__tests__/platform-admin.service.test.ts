import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createPlatformAdminService } from '../platform-admin.service';
import { ServiceError } from '../errors';

const mockRevoke = vi.fn().mockResolvedValue('revoked');
vi.mock('../member-session.service', () => ({
  createMemberSessionService: () => ({
    revokeSessionsAfterRemoval: (...a: unknown[]) => mockRevoke(...a),
  }),
}));

interface TableState {
  row?: Record<string, unknown> | null;
  rowError?: unknown;
  mutError?: unknown;
  count?: number;
}

/**
 * Builds a chainable Supabase mock keyed by table name. Records the payloads
 * passed to update()/insert() so tests can assert what was written.
 */
function makeAdmin(tables: Record<string, TableState>) {
  const updates: Array<{ table: string; payload: Record<string, unknown> }> = [];
  const updateFilters: Array<[string, ...unknown[]]> = [];
  const inserts: Array<{ table: string; payload: Record<string, unknown> }> = [];

  const from = vi.fn((table: string) => {
    const state = tables[table] ?? {};
    const chain: Record<string, unknown> = {};
    chain.select = vi.fn(() => chain);
    chain.eq = vi.fn(() => chain);
    chain.not = vi.fn(() => chain);
    chain.order = vi.fn(() =>
      Promise.resolve({ data: state.row ?? [], error: state.rowError ?? null }),
    );
    chain.is = vi.fn(() => Promise.resolve({ error: state.mutError ?? null }));
    chain.maybeSingle = vi.fn(() =>
      Promise.resolve({ data: state.row ?? null, error: state.rowError ?? null }),
    );
    chain.update = vi.fn((payload: Record<string, unknown>) => {
      updates.push({ table, payload });
      // Terminal a n'importe quel maillon (eq / is / or): chaine ET thenable.
      const term: Record<string, unknown> = {};
      for (const m of ['eq', 'is', 'or', 'not']) {
        term[m] = vi.fn((...args: unknown[]) => {
          updateFilters.push([m, ...args]);
          return term;
        });
      }
      term.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
        Promise.resolve({ error: state.mutError ?? null, count: state.count ?? 1 }).then(res, rej);
      return term;
    });
    chain.insert = vi.fn((payload: Record<string, unknown>) => {
      inserts.push({ table, payload });
      return Promise.resolve({ error: null });
    });
    return chain;
  });

  return { client: { from } as unknown as SupabaseClient, updates, inserts, updateFilters };
}

const list = vi.fn(async (): Promise<{ data: { id: string; status: string }[] }> => ({ data: [] }));
const cancel = vi.fn<(id: string) => Promise<unknown>>(async () => ({}));
const stripe = { subscriptions: { list, cancel } };

const actor = { userId: 'super-1', email: 'boss@attabl.com' };

describe('createPlatformAdminService', () => {
  it('suspendTenant sets the suspend fields, scopes to live rows, and audits', async () => {
    const { client, updates, inserts } = makeAdmin({
      tenants: { row: { name: 'Resto', slug: 'resto' } },
    });

    await createPlatformAdminService(client, stripe).suspendTenant('t-1', actor, 'non-paiement');

    const upd = updates.find((u) => u.table === 'tenants')!;
    expect(upd.payload.is_active).toBe(false);
    expect(upd.payload.suspend_reason).toBe('non-paiement');
    expect(upd.payload.suspended_by).toBe('super-1');
    expect(upd.payload).toHaveProperty('suspended_at');

    const audit = inserts.find((i) => i.table === 'platform_audit_log')!;
    expect(audit.payload.action).toBe('suspend_tenant');
    expect(audit.payload.target_type).toBe('tenant');
    expect(audit.payload.actor_user_id).toBe('super-1');
    expect(audit.payload.target_label).toBe('Resto (resto)');
  });

  it('softDeleteTenant stamps deleted_at/deleted_by and audits soft_delete_tenant', async () => {
    const { client, updates, inserts } = makeAdmin({
      tenants: { row: { name: 'Resto', slug: 'resto' } },
    });

    await createPlatformAdminService(client, stripe).softDeleteTenant('t-1', actor);

    const upd = updates.find((u) => u.table === 'tenants')!;
    expect(upd.payload).toHaveProperty('deleted_at');
    expect(upd.payload.deleted_by).toBe('super-1');
    expect(upd.payload.is_active).toBe(false);
    expect(inserts.find((i) => i.table === 'platform_audit_log')!.payload.action).toBe(
      'soft_delete_tenant',
    );
  });

  it('softDeleteTenant arrete l abonnement par carte avant de fermer', async () => {
    const { client, updates, inserts } = makeAdmin({
      tenants: {
        row: { id: 't-1', name: 'Resto', slug: 'resto', stripe_subscription_id: 'sub_1' },
      },
    });
    cancel.mockImplementationOnce(async () => {
      expect(updates).toEqual([]);
      expect(inserts).toHaveLength(1);
      return {};
    });
    await createPlatformAdminService(client, stripe).softDeleteTenant('t-1', actor);
    expect(cancel).toHaveBeenCalledWith('sub_1');
    expect(updates).toHaveLength(1);
    // Sans attendre Stripe: une restauration ne doit pas rouvrir sans paiement.
    expect(updates[0].payload).toMatchObject({
      is_active: false,
      subscription_status: 'frozen',
      freeze_reason: 'subscription_deleted',
      stripe_subscription_id: null,
    });
    expect(inserts.map((i) => i.payload.action)).toEqual([
      'stop_card_billing',
      'soft_delete_tenant',
    ]);
  });

  it('softDeleteTenant: Stripe injoignable, rien n est ferme', async () => {
    const { client, updates, inserts } = makeAdmin({
      tenants: {
        row: { id: 't-1', name: 'Resto', slug: 'resto', stripe_subscription_id: 'sub_1' },
      },
    });
    cancel.mockRejectedValueOnce(new Error('timeout'));
    await expect(
      createPlatformAdminService(client, stripe).softDeleteTenant('t-1', actor),
    ).rejects.toThrow(/Rien n'a été supprimé/);
    expect(updates).toEqual([]);
    expect(inserts.map((i) => i.payload.action)).toEqual([
      'stop_card_billing',
      'stop_card_billing_failed',
    ]);
  });

  it('softDeleteTenant sans carte: le statut paye autrement ne change pas', async () => {
    const { client, updates, inserts } = makeAdmin({
      tenants: {
        row: { id: 't-1', name: 'Resto', slug: 'resto', subscription_status: 'active' },
      },
    });
    await createPlatformAdminService(client, stripe).softDeleteTenant('t-1', actor);
    expect(updates[0].payload).not.toHaveProperty('subscription_status');
    expect(inserts).toHaveLength(1);
  });

  it('restoreTenant clears the lifecycle fields and audits restore_tenant', async () => {
    // `subscription_status` est NOT NULL en base: un decor sans statut testait
    // un etat impossible, et masquait le fait que la garde doit le lire.
    const { client, updates, inserts } = makeAdmin({
      tenants: { row: { name: 'Resto', slug: 'resto', subscription_status: 'active' } },
    });

    await createPlatformAdminService(client, stripe).restoreTenant('t-1', actor);

    const upd = updates.find((u) => u.table === 'tenants')!;
    expect(upd.payload.deleted_at).toBeNull();
    expect(upd.payload.is_active).toBe(true);
    // Restaurer ne leve plus une suspension: ce n'est pas le meme geste.
    expect(upd.payload).not.toHaveProperty('suspended_at');
    expect(inserts.find((i) => i.table === 'platform_audit_log')!.payload.action).toBe(
      'restore_tenant',
    );
  });

  // Un restaurant GELE ne se remet pas en service par un geste de suspension.
  //
  // Le gel est une decision de FACTURATION (essai expire, abonnement supprime,
  // impaye, litige); la suspension est une decision de PLATEFORME. Les deux
  // ecrivaient dans la meme colonne sans se parler: lever une suspension sur un
  // restaurant gele le remettait en service, et le gel ne gelait plus rien.
  // C'est une fuite de revenu, pas un detail d'ergonomie.
  it('setCustomDomain writes the domain on the live row and audits it (C-083)', async () => {
    const { client, updates, inserts } = makeAdmin({
      tenants: { row: { name: 'Resto', slug: 'resto' } },
    });

    await createPlatformAdminService(client, stripe).setCustomDomain(
      't-1',
      actor,
      'menu.resto.com',
    );

    expect(updates).toEqual([{ table: 'tenants', payload: { custom_domain: 'menu.resto.com' } }]);
    expect(inserts[0]?.payload).toMatchObject({ action: 'set_custom_domain' });
  });

  it('setCustomDomain says so in plain words when another restaurant has the domain', async () => {
    const { client } = makeAdmin({
      tenants: { row: { name: 'Resto', slug: 'resto' }, mutError: { code: '23505' } },
    });

    await expect(
      createPlatformAdminService(client, stripe).setCustomDomain('t-1', actor, 'menu.autre.com'),
    ).rejects.toThrow('Ce domaine est déjà utilisé par un autre restaurant');
  });

  it('unsuspendTenant REFUSE de reactiver un restaurant gele', async () => {
    const { client, updates } = makeAdmin({
      tenants: {
        row: {
          name: 'Resto',
          slug: 'resto',
          subscription_status: 'frozen',
          freeze_reason: 'trial_expired',
        },
      },
    });

    await expect(
      createPlatformAdminService(client, stripe).unsuspendTenant('t-1', actor),
    ).rejects.toThrow(ServiceError);
    // Et surtout: RIEN n'a ete ecrit. Un refus qui ecrit quand meme ne protege rien.
    expect(updates.find((u) => u.table === 'tenants')).toBeUndefined();
  });

  it('le refus nomme la cause du gel, pour que l operateur sache quoi faire', async () => {
    const { client } = makeAdmin({
      tenants: {
        row: {
          name: 'Resto',
          slug: 'resto',
          subscription_status: 'frozen',
          freeze_reason: 'stripe_unpaid',
        },
      },
    });

    await expect(
      createPlatformAdminService(client, stripe).unsuspendTenant('t-1', actor),
    ).rejects.toThrow(/carte impayée/);
  });

  it('restoreTenant REFUSE un restaurant dont les donnees ont ete anonymisees', async () => {
    const { client, updates } = makeAdmin({
      tenants: {
        row: {
          name: 'Resto',
          slug: 'resto',
          subscription_status: 'active',
          anonymized_at: '2026-11-01T00:00:00.000Z',
        },
      },
    });

    await expect(
      createPlatformAdminService(client, stripe).restoreTenant('t-1', actor),
    ).rejects.toThrow(/anonymisées/);
    expect(updates.find((u) => u.table === 'tenants')).toBeUndefined();
  });

  const ILYA = (jours: number) => new Date(Date.now() - jours * 86400000).toISOString();

  it('restoreTenant REFUSE un restaurant supprime depuis plus de 30 jours, meme sans anonymized_at', async () => {
    const { client, updates } = makeAdmin({
      tenants: {
        row: { name: 'Resto', slug: 'resto', subscription_status: 'active', deleted_at: ILYA(40) },
      },
    });

    await expect(
      createPlatformAdminService(client, stripe).restoreTenant('t-1', actor),
    ).rejects.toThrow(/anonymis/);
    expect(updates.find((u) => u.table === 'tenants')).toBeUndefined();
  });

  it('restoreTenant accepte un restaurant supprime depuis 10 jours (temoin positif)', async () => {
    const { client, updates } = makeAdmin({
      tenants: {
        row: { name: 'Resto', slug: 'resto', subscription_status: 'active', deleted_at: ILYA(10) },
      },
    });

    await createPlatformAdminService(client, stripe).restoreTenant('t-1', actor);
    expect(updates.find((u) => u.table === 'tenants')).toBeDefined();
  });

  it('restoreTenant: zero ligne touchee (le cron est passe entre la lecture et l ecriture) = refus', async () => {
    const { client } = makeAdmin({
      tenants: {
        row: { name: 'Resto', slug: 'resto', subscription_status: 'active', deleted_at: ILYA(29) },
        count: 0,
      },
    });

    await expect(
      createPlatformAdminService(client, stripe).restoreTenant('t-1', actor),
    ).rejects.toThrow(ServiceError);
  });

  // Refuser laissait un restaurant gele dans la corbeille jusqu'a l'effacement de
  // ses donnees. Il en sort, mais FERME: jamais `is_active: true` sans abonnement.
  it.each([
    ['gele', { subscription_status: 'frozen', freeze_reason: 'trial_expired' }],
    ['resilie', { subscription_status: 'cancelled' }],
    ['en pause', { subscription_status: 'paused' }],
    ['suspendu', { subscription_status: 'active', suspended_at: '2026-12-01T00:00:00Z' }],
  ])('restoreTenant sort un restaurant %s de la corbeille sans le rouvrir', async (_nom, etat) => {
    const { client, updates, inserts } = makeAdmin({
      tenants: { row: { name: 'Resto', slug: 'resto', ...etat } },
    });

    const res = await createPlatformAdminService(client, stripe).restoreTenant('t-1', actor);

    expect(res).toEqual({ open: false });
    expect(updates.find((u) => u.table === 'tenants')!.payload).toEqual({
      deleted_at: null,
      deleted_by: null,
      is_active: false,
    });
    expect(inserts[0].payload.metadata).toEqual({ open: false });
  });

  it.each(['frozen', 'cancelled', 'paused'])(
    'unsuspendTenant leve la suspension d un restaurant %s sans le rouvrir',
    async (statut) => {
      const { client, updates } = makeAdmin({
        tenants: {
          row: {
            name: 'Resto',
            slug: 'resto',
            subscription_status: statut,
            suspended_at: '2026-12-01T00:00:00Z',
          },
        },
      });

      const res = await createPlatformAdminService(client, stripe).unsuspendTenant('t-1', actor);

      expect(res).toEqual({ open: false });
      expect(updates.find((u) => u.table === 'tenants')!.payload).toMatchObject({
        is_active: false,
        suspended_at: null,
      });
    },
  );

  // ELARGISSEMENT DU 2026-11-07. La garde ne refusait que `frozen`, alors que
  // `isSubscriptionUsable` n'autorise que `trial`, `active` et `past_due`. Un
  // restaurant RESILIE ou EN PAUSE passait donc la garde, et "reactiver" depuis
  // la console le remettait en service sans qu'il paie.
  it.each([
    ['resilie', 'cancelled', /resilie/],
    ['en pause', 'paused', /en pause/],
  ])(
    'unsuspendTenant REFUSE de reactiver un restaurant %s, et le dit en clair',
    async (_nom, statut, messageAttendu) => {
      const { client, updates } = makeAdmin({
        tenants: {
          row: { name: 'Resto', slug: 'resto', subscription_status: statut, freeze_reason: null },
        },
      });

      await expect(
        createPlatformAdminService(client, stripe).unsuspendTenant('t-1', actor),
      ).rejects.toThrow(messageAttendu);
      // Un refus qui ecrit quand meme ne protege rien.
      expect(updates.find((u) => u.table === 'tenants')).toBeUndefined();
    },
  );

  // Le message du GEL ne doit pas etre remplace par celui de la resiliation: il
  // nomme la cause, et c'est elle qui dit a l'operateur quoi faire.
  it('un restaurant gele garde son message de gel, pas celui de la resiliation', async () => {
    const { client } = makeAdmin({
      tenants: {
        row: {
          name: 'Resto',
          slug: 'resto',
          subscription_status: 'frozen',
          freeze_reason: 'dispute',
        },
      },
    });

    await expect(
      createPlatformAdminService(client, stripe).unsuspendTenant('t-1', actor),
    ).rejects.toThrow(/fermé \(litige de paiement\)/);
  });

  // Fail-closed, sans inventer de cause: un statut absent ou inconnu refuse,
  // mais ne s'annonce pas comme une resiliation.
  it('un statut inconnu refuse sans pretendre que le restaurant est resilie', async () => {
    const { client, updates } = makeAdmin({
      tenants: {
        row: { name: 'Resto', slug: 'resto', subscription_status: 'wat', freeze_reason: null },
      },
    });

    await expect(
      createPlatformAdminService(client, stripe).unsuspendTenant('t-1', actor),
    ).rejects.toThrow(/statut: wat/);
    expect(updates.find((u) => u.table === 'tenants')).toBeUndefined();
  });

  // NON-REGRESSION: les restaurants NON geles doivent toujours pouvoir etre
  // reactives. Sans ce cas, on aurait pu "proteger" en bloquant tout le monde.
  it('unsuspendTenant reactive normalement un restaurant non gele', async () => {
    const { client, updates, inserts } = makeAdmin({
      tenants: { row: { name: 'Resto', slug: 'resto', subscription_status: 'active' } },
    });

    await createPlatformAdminService(client, stripe).unsuspendTenant('t-1', actor);

    const upd = updates.find((u) => u.table === 'tenants')!;
    expect(upd.payload.is_active).toBe(true);
    expect(upd.payload.suspended_at).toBeNull();
    expect(inserts.find((i) => i.table === 'platform_audit_log')!.payload.action).toBe(
      'unsuspend_tenant',
    );
  });

  // La liste entitlante vit dans `isSubscriptionUsable`. Ces trois cas la
  // figent du cote de la garde: si elle se resserre, un client qui paie se
  // retrouve coupe depuis la console.
  it.each(['trial', 'active', 'past_due'])(
    'non-regression: un restaurant en %s se reactive toujours',
    async (statut) => {
      const { client, updates } = makeAdmin({
        tenants: { row: { name: 'Resto', slug: 'resto', subscription_status: statut } },
      });

      await createPlatformAdminService(client, stripe).unsuspendTenant('t-1', actor);

      expect(updates.find((u) => u.table === 'tenants')!.payload.is_active).toBe(true);
    },
  );

  it('banAdminUser blocks login and audits ban_user with the tenant scope', async () => {
    const { client, updates, inserts } = makeAdmin({
      admin_users: { row: { email: 'staff@resto.com', tenant_id: 't-1', role: 'waiter' } },
    });

    await createPlatformAdminService(client, stripe).banAdminUser('u-1', actor, 'abus');

    const upd = updates.find((u) => u.table === 'admin_users')!;
    expect(upd.payload.is_active).toBe(false);
    expect(upd.payload.banned_by).toBe('super-1');
    expect(upd.payload.ban_reason).toBe('abus');

    const audit = inserts.find((i) => i.table === 'platform_audit_log')!;
    expect(audit.payload.action).toBe('ban_user');
    expect(audit.payload.target_label).toBe('staff@resto.com');
    expect(audit.payload.tenant_id).toBe('t-1');
  });

  // A-04: un retrait cote plateforme coupe aussi la session du compte.
  it('A-04: banAdminUser et softDeleteAdminUser revoquent la session, unban non', async () => {
    mockRevoke.mockClear();
    const row = { email: 'staff@resto.com', tenant_id: 't-1', role: 'waiter', user_id: 'auth-9' };
    const svc = () =>
      createPlatformAdminService(makeAdmin({ admin_users: { row } }).client, stripe);

    await svc().banAdminUser('u-1', actor, 'abus');
    expect(mockRevoke).toHaveBeenLastCalledWith('t-1', 'auth-9');

    mockRevoke.mockClear();
    await svc().softDeleteAdminUser('u-1', actor);
    expect(mockRevoke).toHaveBeenLastCalledWith('t-1', 'auth-9');

    mockRevoke.mockClear();
    await svc().unbanAdminUser('u-1', actor);
    expect(mockRevoke).not.toHaveBeenCalled();
  });

  // B77: unbanAdminUser reactivait un membre que son RESTAURANT avait seulement
  // desactive (is_active = false sans banned_at): la console l'affichait
  // "Bloque" avec "Debloquer", et l'ex-employe retrouvait l'acces.
  it('B77: unban ne touche qu un compte bloque par la plateforme (banned_at non nul)', async () => {
    const { client, updateFilters } = makeAdmin({
      admin_users: { row: { email: 'staff@resto.com', tenant_id: 't-1', role: 'waiter' } },
    });
    await createPlatformAdminService(client, stripe).unbanAdminUser('u-1', actor);
    expect(updateFilters).toContainEqual(['not', 'banned_at', 'is', null]);
  });

  it('B77: compte desactive par son restaurant (rien a debloquer) -> CONFLICT, aucun audit', async () => {
    const { client, inserts } = makeAdmin({
      admin_users: {
        row: { email: 'staff@resto.com', tenant_id: 't-1', role: 'waiter' },
        count: 0,
      },
    });
    await expect(
      createPlatformAdminService(client, stripe).unbanAdminUser('u-1', actor),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(inserts.find((i) => i.table === 'platform_audit_log')).toBeUndefined();
  });

  // B78: un UPDATE qui ne touche aucune ligne (restaurant ou compte supprime
  // entre-temps) n'est ni annonce reussi ni journalise, et ne coupe aucune session.
  it.each([
    [
      'suspendTenant',
      'tenants',
      (svc: ReturnType<typeof createPlatformAdminService>) => svc.suspendTenant('t-1', actor),
    ],
    [
      'unsuspendTenant',
      'tenants',
      (svc: ReturnType<typeof createPlatformAdminService>) => svc.unsuspendTenant('t-1', actor),
    ],
    [
      'setCustomDomain',
      'tenants',
      (svc: ReturnType<typeof createPlatformAdminService>) =>
        svc.setCustomDomain('t-1', actor, 'menu.resto.com'),
    ],
    [
      'softDeleteTenant',
      'tenants',
      (svc: ReturnType<typeof createPlatformAdminService>) => svc.softDeleteTenant('t-1', actor),
    ],
    [
      'banAdminUser',
      'admin_users',
      (svc: ReturnType<typeof createPlatformAdminService>) => svc.banAdminUser('u-1', actor),
    ],
    [
      'softDeleteAdminUser',
      'admin_users',
      (svc: ReturnType<typeof createPlatformAdminService>) => svc.softDeleteAdminUser('u-1', actor),
    ],
    [
      'restoreAdminUser',
      'admin_users',
      (svc: ReturnType<typeof createPlatformAdminService>) => svc.restoreAdminUser('u-1', actor),
    ],
  ] as const)('B78: %s sans ligne touchee -> CONFLICT, aucun audit', async (_name, table, act) => {
    mockRevoke.mockClear();
    const row =
      table === 'tenants'
        ? { name: 'Resto', slug: 'resto', subscription_status: 'active', freeze_reason: null }
        : { email: 'staff@resto.com', tenant_id: 't-1', role: 'waiter', user_id: 'auth-1' };
    const { client, inserts } = makeAdmin({ [table]: { row, count: 0 } });
    await expect(act(createPlatformAdminService(client, stripe))).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(inserts.find((i) => i.table === 'platform_audit_log')).toBeUndefined();
    expect(mockRevoke).not.toHaveBeenCalled();
  });

  it('restoreAdminUser clears BOTH delete and ban metadata (no contradictory state)', async () => {
    const { client, updates, inserts } = makeAdmin({
      admin_users: { row: { email: 'staff@resto.com', tenant_id: 't-1', role: 'waiter' } },
    });

    await createPlatformAdminService(client, stripe).restoreAdminUser('u-1', actor);

    const upd = updates.find((u) => u.table === 'admin_users')!;
    expect(upd.payload.is_active).toBe(true);
    expect(upd.payload.deleted_at).toBeNull();
    // A restored account must not stay flagged as banned, or it would be active
    // (dashboard access) yet labelled "banned" in the console.
    expect(upd.payload.banned_at).toBeNull();
    expect(upd.payload.banned_by).toBeNull();
    expect(upd.payload.ban_reason).toBeNull();
    expect(inserts.find((i) => i.table === 'platform_audit_log')!.payload.action).toBe(
      'restore_user',
    );
  });

  it('throws NOT_FOUND when the tenant does not exist', async () => {
    const { client } = makeAdmin({ tenants: { row: null } });
    await expect(
      createPlatformAdminService(client, stripe).suspendTenant('missing', actor),
    ).rejects.toBeInstanceOf(ServiceError);
  });

  it('throws INTERNAL when the update fails', async () => {
    const { client } = makeAdmin({
      tenants: { row: { name: 'Resto', slug: 'resto' }, mutError: { message: 'boom' } },
    });
    await expect(
      createPlatformAdminService(client, stripe).suspendTenant('t-1', actor),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
  });

  // B75: la place a pu etre reprise pendant le blocage ou la suppression.
  it.each([
    [
      'unbanAdminUser',
      (svc: ReturnType<typeof createPlatformAdminService>) => svc.unbanAdminUser('u-1', actor),
    ],
    [
      'restoreAdminUser',
      (svc: ReturnType<typeof createPlatformAdminService>) => svc.restoreAdminUser('u-1', actor),
    ],
  ])(
    'B75: %s, formule pleine -> CONFLICT avec un message clair, aucun audit',
    async (_nom, appel) => {
      const { client, inserts } = makeAdmin({
        admin_users: {
          row: { email: 'staff@resto.com', tenant_id: 't-1', role: 'waiter' },
          mutError: { code: '23514', message: 'Seat limit reached (staff) for plan starter' },
        },
      });
      const err = await appel(createPlatformAdminService(client, stripe)).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ServiceError);
      expect((err as ServiceError).code).toBe('CONFLICT');
      expect((err as ServiceError).message).toContain('plus de place libre');
      expect(inserts.find((i) => i.table === 'platform_audit_log')).toBeUndefined();
    },
  );
});
