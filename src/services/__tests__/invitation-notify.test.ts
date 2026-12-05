import { describe, it, expect, vi } from 'vitest';

import { notifyMemberJoined } from '../invitation-notify';

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

/**
 * Audit PR #550 M3 : la notification au proprietaire est la seule attenuation du
 * residuel N5 (lien transfere ou consomme par un second compte de l'invitant).
 */

interface Row {
  id: string;
  user_id: string | null;
  full_name: string | null;
  postes: string[];
}

const OWNER: Row = { id: 'au-owner', user_id: 'u-owner', full_name: 'Patron', postes: ['owner'] };
const MANAGER: Row = {
  id: 'au-gerant',
  user_id: 'u-gerant',
  full_name: 'Moussa',
  postes: ['manager'],
};

function fakeClient(opts: { rows?: Row[]; readError?: boolean } = {}) {
  const inserts: Array<Record<string, unknown>> = [];
  const client = {
    from(table: string) {
      if (table === 'notifications') {
        return {
          insert: async (payload: Record<string, unknown>) => {
            inserts.push(payload);
            return { error: null };
          },
        };
      }
      if (table === 'admin_users') {
        const chain: Record<string, unknown> = {};
        chain.select = () => chain;
        chain.eq = () => chain;
        chain.is = () => chain;
        chain.or = async () =>
          opts.readError
            ? { data: null, error: { message: 'panne' } }
            : { data: opts.rows ?? [], error: null };
        return chain;
      }
      throw new Error(`table non simulee: ${table}`);
    },
  };
  return { client: client as never, inserts };
}

const joined = (invitedBy: string) => ({
  tenantId: 't-1',
  memberName: 'Awa',
  memberEmail: 'awa@gmail.com',
  postes: ['waiter'],
  invitedBy,
});

describe('notifyMemberJoined', () => {
  it('invitant gerant : une notification a l equipe ET une au proprietaire (nom, adresse, postes, invitant)', async () => {
    const { client, inserts } = fakeClient({ rows: [OWNER, MANAGER] });
    await notifyMemberJoined(client, joined('au-gerant'));

    expect(inserts).toHaveLength(2);
    expect(inserts[0]).toMatchObject({
      tenant_id: 't-1',
      user_id: null,
      body: 'Awa a rejoint votre equipe.',
    });
    const toOwner = inserts[1];
    expect(toOwner).toMatchObject({ tenant_id: 't-1', user_id: 'u-owner', type: 'info' });
    const body = String(toOwner.body);
    expect(body).toContain('Awa');
    expect(body).toContain('awa@gmail.com');
    expect(body).toContain('Serveur');
    expect(body).toContain('Moussa');
  });

  it('temoin negatif : invitant = proprietaire, pas de doublon (une seule notification)', async () => {
    const { client, inserts } = fakeClient({ rows: [OWNER] });
    await notifyMemberJoined(client, joined('au-owner'));
    expect(inserts).toHaveLength(1);
    expect(inserts[0].user_id).toBeNull();
  });

  it('lecture du proprietaire en panne : aucune exception, la notification d equipe part quand meme', async () => {
    const { client, inserts } = fakeClient({ readError: true });
    await expect(notifyMemberJoined(client, joined('au-gerant'))).resolves.toBeUndefined();
    expect(inserts).toHaveLength(1);
    expect(inserts[0].user_id).toBeNull();
  });

  it('proprietaire sans compte rattache : pas de notification personnelle', async () => {
    const { client, inserts } = fakeClient({ rows: [{ ...OWNER, user_id: null }, MANAGER] });
    await notifyMemberJoined(client, joined('au-gerant'));
    expect(inserts).toHaveLength(1);
  });
});
