import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

// Audit L2-M1 (2026-12-13): l'entree d'un super administrateur en
// proprietaire virtuel n'etait tracee que par le bouton de la console.

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => {
    throw new Error('le test injecte son client');
  },
}));

import {
  ACTION_ACCES_PROPRIETAIRE_VIRTUEL,
  PERIODE_TRACE_SECONDES,
  tracerAccesProprietaireVirtuel,
} from '../trace-proprietaire-virtuel';

interface Ligne {
  action: string;
  actor_user_id: string;
  tenant_id: string;
  metadata: { voie: string };
  created_at: string;
}

/**
 * Faux `platform_audit_log` en memoire: applique VRAIMENT les filtres poses
 * (eq, gte), pour que la deduplication soit testee et pas seulement supposee.
 */
function journal(
  options: { lectureEnErreur?: boolean; ecritureEnErreur?: boolean; nowMs?: number } = {},
) {
  const lignes: Ligne[] = [];
  const inserts: unknown[] = [];
  const admin = {
    from: () => {
      const filtres: Array<(l: Ligne) => boolean> = [];
      const chain: Record<string, unknown> = {
        select: () => chain,
        limit: () => chain,
        eq: (col: string, val: unknown) => {
          filtres.push((l) =>
            col === 'metadata->>voie'
              ? l.metadata.voie === val
              : (l as unknown as Record<string, unknown>)[col] === val,
          );
          return chain;
        },
        gte: (col: string, val: string) => {
          filtres.push((l) => (l as unknown as Record<string, string>)[col] >= val);
          return chain;
        },
        maybeSingle: async () =>
          options.lectureEnErreur
            ? { data: null, error: { message: 'boom' } }
            : { data: lignes.find((l) => filtres.every((f) => f(l))) ?? null, error: null },
        insert: async (row: Record<string, unknown>) => {
          inserts.push(row);
          if (options.ecritureEnErreur) return { error: { message: 'boom' } };
          lignes.push({
            ...(row as unknown as Ligne),
            created_at: new Date(options.nowMs ?? Date.now()).toISOString(),
          });
          return { error: null };
        },
      };
      return chain;
    },
  } as unknown as SupabaseClient;
  return { admin, lignes, inserts };
}

const ACTEUR = { userId: 'super-1', email: 'ops@attabl.com' };

describe('tracerAccesProprietaireVirtuel', () => {
  beforeEach(() => vi.clearAllMocks());

  it('premiere entree: une ligne tenant_admin_access est ecrite, avec la voie', async () => {
    const { admin, inserts } = journal();
    expect(await tracerAccesProprietaireVirtuel(ACTEUR, 'tenant-1', 'action', { admin })).toBe(
      true,
    );
    expect(inserts).toEqual([
      expect.objectContaining({
        action: ACTION_ACCES_PROPRIETAIRE_VIRTUEL,
        actor_user_id: 'super-1',
        actor_email: 'ops@attabl.com',
        target_type: 'tenant',
        target_id: 'tenant-1',
        tenant_id: 'tenant-1',
        metadata: { voie: 'action' },
      }),
    ]);
  });

  it('dix requetes dans l heure: le journal est ecrit UNE fois (pas d inondation)', async () => {
    const { admin, inserts } = journal();
    for (let i = 0; i < 10; i += 1) {
      expect(await tracerAccesProprietaireVirtuel(ACTEUR, 'tenant-1', 'page', { admin })).toBe(
        true,
      );
    }
    expect(inserts).toHaveLength(1);
  });

  it('temoin: autre restaurant, autre voie ou autre operateur: nouvelle ligne', async () => {
    const { admin, inserts } = journal();
    await tracerAccesProprietaireVirtuel(ACTEUR, 'tenant-1', 'page', { admin });
    await tracerAccesProprietaireVirtuel(ACTEUR, 'tenant-2', 'page', { admin });
    await tracerAccesProprietaireVirtuel(ACTEUR, 'tenant-1', 'action', { admin });
    await tracerAccesProprietaireVirtuel({ userId: 'super-2' }, 'tenant-1', 'page', { admin });
    expect(inserts).toHaveLength(4);
  });

  it('une heure plus tard: une nouvelle ligne (une par periode)', async () => {
    const debut = Date.parse('2026-12-14T10:00:00Z');
    const { admin, inserts } = journal({ nowMs: debut });
    await tracerAccesProprietaireVirtuel(ACTEUR, 'tenant-1', 'page', { admin, nowMs: debut });
    await tracerAccesProprietaireVirtuel(ACTEUR, 'tenant-1', 'page', {
      admin,
      nowMs: debut + (PERIODE_TRACE_SECONDES - 60) * 1000,
    });
    expect(inserts).toHaveLength(1);
    await tracerAccesProprietaireVirtuel(ACTEUR, 'tenant-1', 'page', {
      admin,
      nowMs: debut + (PERIODE_TRACE_SECONDES + 60) * 1000,
    });
    expect(inserts).toHaveLength(2);
  });

  it('lecture du journal en echec: false, et rien n est ecrit a l aveugle', async () => {
    const { admin, inserts } = journal({ lectureEnErreur: true });
    expect(await tracerAccesProprietaireVirtuel(ACTEUR, 'tenant-1', 'action', { admin })).toBe(
      false,
    );
    expect(inserts).toHaveLength(0);
  });

  it('ecriture du journal en echec: false', async () => {
    const { admin } = journal({ ecritureEnErreur: true });
    expect(await tracerAccesProprietaireVirtuel(ACTEUR, 'tenant-1', 'action', { admin })).toBe(
      false,
    );
  });

  it('client de service indisponible: false, sans lever', async () => {
    expect(await tracerAccesProprietaireVirtuel(ACTEUR, 'tenant-1', 'page')).toBe(false);
  });
});
