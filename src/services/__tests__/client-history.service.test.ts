import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { loadClientHistory, movementsOf } from '../client-history.service';
import type { PlatformTenantRow } from '@/types/platform-admin.types';

type Reponse = { data: unknown[] | null; error: unknown };

/** Un client dont chaque table rend sa reponse, et qui note ses filtres. */
function faux(reponses: Record<string, Partial<Reponse>>) {
  const filtres: Record<string, Array<[string, unknown]>> = {};
  const from = vi.fn((table: string) => {
    filtres[table] = [];
    const requete: Record<string, unknown> = {
      then: (ok: (r: Reponse) => unknown) =>
        Promise.resolve({ data: [], error: null, ...reponses[table] }).then(ok),
    };
    for (const m of ['select', 'order', 'limit']) requete[m] = () => requete;
    for (const m of ['eq', 'in']) {
      requete[m] = (champ: string, valeur: unknown) => {
        filtres[table].push([champ, valeur]);
        return requete;
      };
    }
    return requete;
  });
  return { admin: { from } as unknown as SupabaseClient, filtres };
}

const paiement = (id: string, decided_at: string | null, created_at: string) => ({
  id,
  tenant_id: 'a',
  operator: 'manual',
  amount: 39000,
  received_amount: null,
  currency: 'XOF',
  payment_method: 'cash',
  decided_at,
  created_at,
});

describe('historique d un client', () => {
  it('ne lit que ce restaurant, et que les paiements appliques', async () => {
    const { admin, filtres } = faux({});
    await loadClientHistory(admin, 'a');
    expect(filtres.subscription_mm_payments).toEqual([
      ['tenant_id', 'a'],
      ['status', 'applied'],
    ]);
    expect(filtres.platform_audit_log[0]).toEqual(['target_id', 'a']);
    expect(filtres.subscription_payment_waits).toEqual([['tenant_id', 'a']]);
  });

  it('range par date de decision, la plus recente d abord', async () => {
    const { admin } = faux({
      subscription_mm_payments: {
        data: [
          paiement('ancien', '2026-10-01T00:00:00Z', '2026-12-01T00:00:00Z'),
          paiement('recent', null, '2026-11-01T00:00:00Z'),
        ],
      },
    });
    const { payments } = await loadClientHistory(admin, 'a');
    expect(payments.map((p) => p.id)).toEqual(['recent', 'ancien']);
  });

  it.each(['subscription_mm_payments', 'platform_audit_log', 'subscription_payment_waits'])(
    'une lecture ratee (%s) est une erreur, jamais une liste vide',
    async (table) => {
      const { admin } = faux({ [table]: { data: null, error: { message: 'coupee' } } });
      await expect(loadClientHistory(admin, 'a')).rejects.toThrow('Historique illisible.');
    },
  );

  it('une liste coupee a 1000 lignes ne donne pas un total faux', async () => {
    const { admin } = faux({ subscription_mm_payments: { data: Array(1000).fill({}) } });
    await expect(loadClientHistory(admin, 'a')).rejects.toThrow('Historique illisible.');
  });

  it('chaque geste lu au journal a son mouvement', async () => {
    const { admin, filtres } = faux({});
    await loadClientHistory(admin, 'a');
    const actions = filtres.platform_audit_log.find(([champ]) => champ === 'action')?.[1];
    const restaurant = {
      id: 'a',
      name: 'Resto',
      created_at: '2026-01-01T00:00:00Z',
      deleted_at: null,
    } as PlatformTenantRow;
    const audit = (actions as string[]).map((action, i) => ({
      action,
      target_id: 'a',
      created_at: `2026-02-0${i + 1}T00:00:00Z`,
      metadata: null,
    }));
    const mouvements = movementsOf(restaurant, { payments: [], audit, keptOpen: [] });
    expect(mouvements.map((m) => m.kind)).toEqual(['restored', 'unblocked', 'blocked', 'arrived']);
  });
});
