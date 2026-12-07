import { describe, it, expect, vi } from 'vitest';
import { inviterStillAllows } from '../invitation-rights';
import { canGrantPostes } from '@/lib/auth/poste-authority';
import { getEffectiveLevels } from '@/lib/permissions';
import { STAFF_POSTES, type StaffPoste } from '@/types/permission.types';

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

interface Inviter {
  postes: string[];
  permission_overrides?: Record<string, boolean> | null;
  is_active?: boolean;
  deleted_at?: string | null;
}

function client(
  inviter: Inviter | null,
  posteRows: Array<{ poste: string; permissions: Record<string, boolean> }> = [],
  opts: { inviterError?: boolean; settingsError?: boolean } = {},
) {
  return {
    from(table: string) {
      if (table === 'admin_users') {
        const chain: Record<string, unknown> = {};
        chain.select = () => chain;
        chain.eq = () => chain;
        chain.maybeSingle = async () =>
          opts.inviterError
            ? { data: null, error: { message: 'panne' } }
            : {
                data: inviter && {
                  is_active: true,
                  deleted_at: null,
                  permission_overrides: null,
                  ...inviter,
                },
                error: null,
              };
        return chain;
      }
      if (table === 'poste_permissions') {
        return {
          select: () => ({
            eq: () => ({
              in: async () =>
                opts.settingsError
                  ? { data: null, error: { message: 'panne' } }
                  : { data: posteRows, error: null },
            }),
          }),
        };
      }
      throw new Error(`table non simulee: ${table}`);
    },
  } as never;
}

const invitation = (postes: StaffPoste[], overrides: Record<string, boolean> | null = null) => ({
  id: 'inv-1',
  tenant_id: 't-1',
  invited_by: 'au-1',
  postes,
  permission_overrides: overrides,
});

describe('inviterStillAllows - controle de l invitant a l acceptation (M7)', () => {
  it('gerant intact : il fait entrer un serveur', async () => {
    expect(await inviterStillAllows(client({ postes: ['manager'] }), invitation(['waiter']))).toBe(
      'allowed',
    );
  });

  it('gerant retire, desactive, ou introuvable : refus', async () => {
    expect(
      await inviterStillAllows(
        client({ postes: ['manager'], deleted_at: '2026-12-01' }),
        invitation(['waiter']),
      ),
    ).toBe('denied');
    expect(
      await inviterStillAllows(
        client({ postes: ['manager'], is_active: false }),
        invitation(['waiter']),
      ),
    ).toBe('denied');
    expect(await inviterStillAllows(client(null), invitation(['waiter']))).toBe('denied');
  });

  it('invitant efface (invited_by NULL apres suppression de son compte) : refus, sans lecture', async () => {
    // invited_by n'est type nullable que par la base (migration 20261205220000).
    const orpheline = { ...invitation(['waiter']), invited_by: null as unknown as string };
    // Temoin : meme un gerant intact en base ne rend pas 'allowed' ; et une panne
    // de lecture ne transforme pas le refus en 'unknown' (aucune lecture faite).
    expect(await inviterStillAllows(client({ postes: ['manager'] }), orpheline)).toBe('denied');
    expect(
      await inviterStillAllows(
        client({ postes: ['manager'] }, [], { inviterError: true }),
        orpheline,
      ),
    ).toBe('denied');
    expect(await inviterStillAllows(client({ postes: ['manager'] }), invitation(['waiter']))).toBe(
      'allowed',
    );
  });

  it('gerant prive de team.manage : refus', async () => {
    expect(
      await inviterStillAllows(
        client({ postes: ['manager'], permission_overrides: { 'team.manage': false } }),
        invitation(['waiter']),
      ),
    ).toBe('denied');
  });

  it('le poste de l invitant a perdu un droit que l invitation donne : refus', async () => {
    expect(
      await inviterStillAllows(
        client({ postes: ['manager'] }, [
          { poste: 'manager', permissions: { 'orders.pay': false } },
        ]),
        invitation(['cashier']),
      ),
    ).toBe('denied');
  });

  it('reglage par personne de l invitation au-dessus du gerant : refus ; proprietaire : oui', async () => {
    const plus = invitation(['manager'], { 'billing.manage': true });
    expect(await inviterStillAllows(client({ postes: ['manager'] }), plus)).toBe('denied');
    expect(await inviterStillAllows(client({ postes: ['owner'] }), plus)).toBe('allowed');
  });

  it('lecture de l invitant ou des reglages en panne : unknown (reessayable), jamais denied', async () => {
    expect(
      await inviterStillAllows(
        client({ postes: ['owner'] }, [], { inviterError: true }),
        invitation(['waiter']),
      ),
    ).toBe('unknown');
    expect(
      await inviterStillAllows(
        client({ postes: ['manager'] }, [], { settingsError: true }),
        invitation(['waiter']),
      ),
    ).toBe('unknown');
  });

  it('parite avec canGrantPostes (meme regle qu a la creation) pour chaque poste donne par un gerant', async () => {
    const managerLevels = getEffectiveLevels({ postes: ['manager'] });
    for (const poste of STAFF_POSTES) {
      const attendu =
        managerLevels['team.manage'] === 'full' && canGrantPostes(managerLevels, [poste]);
      expect(await inviterStillAllows(client({ postes: ['manager'] }), invitation([poste]))).toBe(
        attendu ? 'allowed' : 'denied',
      );
    }
  });
});
