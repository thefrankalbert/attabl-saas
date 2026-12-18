import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveAdminPermission, resolveLiveMember } from '../resolve-admin-permission';
import { getEffectiveLevels } from '@/lib/permissions';
import { claimsAal2, rpcConformes } from './plateforme-fixtures';

type Reply = { data: unknown; error: unknown };

/**
 * Faux client. `admin_users`: une file de reponses (1er appel = ligne de membre,
 * 2e appel = recherche super admin). `poste_permissions`: select().eq().in()
 * rend un TABLEAU de lignes.
 */
function client(
  admin: Reply[],
  poste: Reply = { data: [], error: null },
  aal: 'aal1' | 'aal2' | null = 'aal2',
  plateforme: { ageSeconds?: number; conformes?: boolean | 'erreur' } = {},
): SupabaseClient {
  const queue = [...admin];
  return {
    // Niveau de la session (revendication `aal` verifiee par getClaims).
    auth: {
      getClaims: async () =>
        aal
          ? {
              data: { claims: aal === 'aal2' ? claimsAal2(plateforme.ageSeconds) : { aal } },
              error: null,
            }
          : { data: null, error: { message: 'x' } },
    },
    rpc: rpcConformes(plateforme.conformes ?? true),
    from: (table: string) => {
      if (table === 'poste_permissions') {
        const c: Record<string, unknown> = {};
        for (const m of ['select', 'eq']) c[m] = () => c;
        c.in = async () => poste;
        return c;
      }
      const chain: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'is', 'or', 'limit']) chain[m] = () => chain;
      chain.maybeSingle = async () => queue.shift() ?? { data: null, error: null };
      return chain;
    },
  } as unknown as SupabaseClient;
}

const member = (over: Record<string, unknown> = {}): Reply => ({
  data: {
    id: 'au-1',
    postes: ['cashier'],
    permission_overrides: null,
    is_super_admin: false,
    ...over,
  },
  error: null,
});

const panne: Reply = { data: null, error: { message: 'timeout' } };

describe('resolveAdminPermission - reglages du restaurant', () => {
  it('temoin: sans reglage, le caissier peut encaisser (matrice par defaut)', async () => {
    const r = await resolveAdminPermission(client([member()]), 'u1', 't1', 'orders.pay');
    expect(r.allowed).toBe(true);
    expect(r.postes).toEqual(['cashier']);
    expect(r.adminUserId).toBe('au-1');
  });

  it('un reglage du restaurant qui retire le droit le refuse', async () => {
    const r = await resolveAdminPermission(
      client([member()], {
        data: [{ poste: 'cashier', permissions: { 'orders.pay': false } }],
        error: null,
      }),
      'u1',
      't1',
      'orders.pay',
    );
    expect(r.allowed).toBe(false);
  });

  it('ECHEC FERME: si la lecture des reglages echoue, l acces est refuse', async () => {
    const r = await resolveAdminPermission(client([member()], panne), 'u1', 't1', 'orders.pay');
    expect(r.allowed).toBe(false);
    expect(r.postes).toEqual(['cashier']);
  });

  it('la panne ne ferme rien a ceux dont la reponse ne depend pas des reglages', async () => {
    const proprietaire = await resolveAdminPermission(
      client([member({ postes: ['owner'] })], panne),
      'u1',
      't1',
      'orders.pay',
    );
    expect(proprietaire.allowed).toBe(true);
    expect(proprietaire.postes).toEqual(['owner']);

    const droitIndividuel = await resolveAdminPermission(
      client([member({ permission_overrides: { 'orders.pay': true } })], panne),
      'u1',
      't1',
      'orders.pay',
    );
    expect(droitIndividuel.allowed).toBe(true);
  });
});

describe('resolveAdminPermission - super administrateur', () => {
  const owner = getEffectiveLevels({ postes: ['owner'] });

  it('reconnu par is_super_admin sur la ligne de membre', async () => {
    const r = await resolveAdminPermission(
      client([member({ postes: ['waiter'], is_super_admin: true })]),
      'u1',
      't1',
      'team.manage',
    );
    expect(r).toMatchObject({ allowed: true, postes: ['owner'], adminUserId: 'au-1' });
    expect(r.levels).toEqual(owner);
  });

  it('ne reconnait PAS un ancien role = super_admin sans drapeau', async () => {
    const r = await resolveAdminPermission(
      client([member({ postes: ['waiter'], role: 'super_admin' })]),
      'u1',
      't1',
      'team.manage',
    );
    expect(r.allowed).toBe(false);
  });

  it('temoin: la meme ligne sans marque de plateforme reste refusee', async () => {
    const r = await resolveAdminPermission(
      client([member({ postes: ['waiter'] })]),
      'u1',
      't1',
      'team.manage',
    );
    expect(r.allowed).toBe(false);
  });

  it('non membre mais super admin vivant: proprietaire virtuel', async () => {
    const r = await resolveAdminPermission(
      client([
        { data: null, error: null },
        { data: { id: 'au-super' }, error: null },
      ]),
      'u1',
      't1',
      'team.manage',
    );
    expect(r).toMatchObject({ allowed: true, postes: ['owner'], adminUserId: 'au-super' });
  });

  // Audit PR #570 F3 : comme is_super_admin() de la base, aal2 obligatoire.
  it.each([
    ['aal1', 'aal1' as const],
    ['niveau illisible', null],
  ])('ligne de membre drapeau, session %s: droits de ses postes seulement', async (_n, aal) => {
    const r = await resolveAdminPermission(
      client([member({ postes: ['waiter'], is_super_admin: true })], undefined, aal),
      'u1',
      't1',
      'team.manage',
    );
    expect(r).toMatchObject({ allowed: false, postes: ['waiter'] });
  });

  it('non membre super admin vivant en session aal1: refuse', async () => {
    const r = await resolveAdminPermission(
      client(
        [
          { data: null, error: null },
          { data: { id: 'au-super' }, error: null },
        ],
        undefined,
        'aal1',
      ),
      'u1',
      't1',
      'team.manage',
    );
    expect(r).toMatchObject({
      allowed: false,
      postes: null,
      adminUserId: null,
      needsMfa: true,
    });
  });

  it('non membre super admin vivant, niveau illisible: refuse SANS invite (echec ferme)', async () => {
    const r = await resolveAdminPermission(
      client(
        [
          { data: null, error: null },
          { data: { id: 'au-super' }, error: null },
        ],
        undefined,
        null,
      ),
      'u1',
      't1',
      'team.manage',
    );
    expect(r).toMatchObject({ allowed: false, needsMfa: false });
  });

  it('temoin negatif: non super admin en aal1, pas d invite (needsMfa faux)', async () => {
    const r = await resolveAdminPermission(
      client([], undefined, 'aal1'),
      'u1',
      't1',
      'team.manage',
    );
    expect(r).toMatchObject({ allowed: false, needsMfa: false });
  });

  it('temoin positif: super admin aal2, admis, needsMfa faux', async () => {
    const r = await resolveAdminPermission(
      client([
        { data: null, error: null },
        { data: { id: 'au-super' }, error: null },
      ]),
      'u1',
      't1',
      'team.manage',
    );
    expect(r).toMatchObject({ allowed: true, needsMfa: false });
  });

  it('client de service sans session: le niveau vient de options.authClient', async () => {
    const service = client(
      [
        { data: null, error: null },
        { data: { id: 'au-super' }, error: null },
      ],
      undefined,
      null,
    );
    const session = client([], undefined, 'aal2');
    const r = await resolveAdminPermission(service, 'u1', 't1', 'team.manage', {
      authClient: session,
    });
    expect(r).toMatchObject({ allowed: true, postes: ['owner'] });
  });

  describe('preuve de plateforme (facteurs approuves; 15 min en proprietaire virtuel)', () => {
    const nonMembreSuper: Reply[] = [
      { data: null, error: null },
      { data: { id: 'au-super' }, error: null },
    ];
    const DOUZE_H = 12 * 3600;
    const QUINZE_MIN = 15 * 60;

    it('proprietaire virtuel, code de 14 min: admis', async () => {
      const r = await resolveAdminPermission(
        client(nonMembreSuper, undefined, 'aal2', { ageSeconds: QUINZE_MIN - 60 }),
        'u1',
        't1',
        'team.manage',
      );
      expect(r).toMatchObject({ allowed: true, needsMfa: false });
    });

    it('proprietaire virtuel, code de 16 min (pourtant dans les 12 h): refuse AVEC invite (L2-M1)', async () => {
      const r = await resolveAdminPermission(
        client(nonMembreSuper, undefined, 'aal2', { ageSeconds: QUINZE_MIN + 60 }),
        'u1',
        't1',
        'team.manage',
      );
      expect(r).toMatchObject({ allowed: false, postes: null, needsMfa: true });
    });

    it('temoin: ligne de plateforme MEMBRE du restaurant, code de 16 min: proprietaire (12 h)', async () => {
      const r = await resolveAdminPermission(
        client([member({ postes: ['waiter'], is_super_admin: true })], undefined, 'aal2', {
          ageSeconds: QUINZE_MIN + 60,
        }),
        'u1',
        't1',
        'team.manage',
      );
      expect(r).toMatchObject({ allowed: true, postes: ['owner'] });
    });

    it('facteur non approuve: refuse SANS invite (la saisie d un code n y changerait rien)', async () => {
      const r = await resolveAdminPermission(
        client(nonMembreSuper, undefined, 'aal2', { conformes: false }),
        'u1',
        't1',
        'team.manage',
      );
      expect(r).toMatchObject({ allowed: false, postes: null, needsMfa: false });
    });

    it('erreur de l appel SQL: refuse (echec ferme)', async () => {
      const r = await resolveAdminPermission(
        client(nonMembreSuper, undefined, 'aal2', { conformes: 'erreur' }),
        'u1',
        't1',
        'team.manage',
      );
      expect(r).toMatchObject({ allowed: false, needsMfa: false });
    });

    it('ligne de membre drapeau, preuve trop ancienne: droits de ses postes seulement', async () => {
      const r = await resolveAdminPermission(
        client([member({ postes: ['waiter'], is_super_admin: true })], undefined, 'aal2', {
          ageSeconds: DOUZE_H + 60,
        }),
        'u1',
        't1',
        'team.manage',
      );
      expect(r).toMatchObject({ allowed: false, postes: ['waiter'] });
    });
  });

  it('non membre et pas super admin: refuse, sans poste', async () => {
    const r = await resolveAdminPermission(client([]), 'u1', 't1', 'team.manage');
    expect(r).toMatchObject({ allowed: false, postes: null, adminUserId: null });
  });
});

describe('resolveLiveMember', () => {
  it('rend le membre vivant avec ses droits', async () => {
    const m = await resolveLiveMember(client([member({ postes: ['manager'] })]), 'u1', 't1');
    expect(m).toMatchObject({
      adminUserId: 'au-1',
      postes: ['manager'],
      isOwner: false,
      isPlatformRow: false,
    });
    expect(m?.levels['orders.take']).toBe('full');
  });

  it('ne donne PAS le passe-droit a un super admin non membre', async () => {
    // Aucune ligne de membre; une ligne super admin existerait en 2e lecture,
    // mais resolveLiveMember ne la consulte pas.
    const m = await resolveLiveMember(
      client([
        { data: null, error: null },
        { data: { id: 'au-super' }, error: null },
      ]),
      'u1',
      't1',
    );
    expect(m).toBeNull();
  });

  it('membre inactif ou retire (la base ne rend aucune ligne): refuse', async () => {
    expect(await resolveLiveMember(client([{ data: null, error: null }]), 'u1', 't1')).toBeNull();
  });

  it('marque la ligne de plateforme', async () => {
    const m = await resolveLiveMember(
      client([member({ postes: ['manager'], is_super_admin: true })]),
      'u1',
      't1',
    );
    expect(m?.isPlatformRow).toBe(true);
  });
});
