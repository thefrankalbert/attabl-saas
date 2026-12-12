import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from './errors';

/**
 * Sessions de caisse et comptage a l'aveugle (lot 3 des roles, F.7 a F.9).
 *
 * Toutes les regles vivent en base (migration 20261204190000) : une caisse
 * ouverte par restaurant, fond par defaut regle par le gerant, une seule
 * declaration du caissier, attendu et ecart lus par le gerant seulement. Le
 * caissier n'a AUCUNE lecture de l'attendu : `myCash` ne le rend pas.
 */

/** Etat de la caisse vu par le caissier : jamais d'attendu ni d'ecart. */
export interface CashierView {
  defaultFloat: number;
  session: {
    id: string;
    status: 'open' | 'counted';
    openedAt: string;
    /** Nul quand le compte de l'ouvreur a ete supprime (opened_by a NULL). */
    openedByName: string | null;
    openingFloat: number;
    counted: boolean;
  } | null;
}

/** Apercu du gerant avant cloture. */
export interface CashPreview {
  expected: number | null;
  counted: number | null;
  variance: number | null;
  cashAfterCount: number;
}

export interface CashSessionRow {
  id: string;
  status: 'open' | 'counted' | 'closed';
  openedAt: string;
  openedByName: string | null;
  openingFloat: number;
  countedAt: string | null;
  countedByName: string | null;
  countedAmount: number | null;
  closedAt: string | null;
  closedByName: string | null;
  expectedAmount: number | null;
  variance: number | null;
  closeNote: string | null;
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

function mapError(error: { code?: string; hint?: string; message?: string }, fallback: string) {
  switch (error.hint) {
    case 'caisse_deja_ouverte':
      return new ServiceError('Une caisse est déjà ouverte pour ce restaurant.', 'CONFLICT', error);
    case 'fond_reserve_gerant':
      return new ServiceError('Seul le gérant change le fond du jour.', 'UNAUTHORIZED', error);
    case 'deja_comptee':
      return new ServiceError(
        'La caisse est déjà comptée. Un nouveau comptage se demande au gérant.',
        'CONFLICT',
        error,
      );
    case 'pas_de_comptage':
      return new ServiceError('Aucun comptage a refaire.', 'CONFLICT', error);
    case 'deja_cloturee':
      return new ServiceError('Cette caisse est déjà clôturée.', 'CONFLICT', error);
    case 'montant_requis':
      return new ServiceError('Saisissez le montant compte.', 'VALIDATION', error);
    default:
      break;
  }
  if (error.code === '42501') {
    return new ServiceError(
      'Vos droits ne permettent pas ce geste de caisse.',
      'UNAUTHORIZED',
      error,
    );
  }
  if (error.code === '22023') return new ServiceError('Donnees invalides', 'VALIDATION', error);
  return new ServiceError(fallback, 'INTERNAL', error);
}

export function createCashSessionService(supabase: SupabaseClient) {
  return {
    async myCash(tenantId: string): Promise<CashierView> {
      const { data, error } = await supabase.rpc('ma_caisse', { p_tenant: tenantId });
      if (error) throw mapError(error, 'Lecture de la caisse impossible');
      const raw = (data ?? {}) as {
        fond_defaut?: number;
        session?: {
          id: string;
          status: 'open' | 'counted';
          opened_at: string;
          opened_by_nom: string | null;
          opening_float: number;
          compte: boolean;
        } | null;
      };
      return {
        defaultFloat: Number(raw.fond_defaut ?? 0),
        session: raw.session
          ? {
              id: raw.session.id,
              status: raw.session.status,
              openedAt: raw.session.opened_at,
              openedByName: raw.session.opened_by_nom ?? null,
              openingFloat: Number(raw.session.opening_float),
              counted: raw.session.compte === true,
            }
          : null,
      };
    },

    async open(tenantId: string, openingFloat?: number): Promise<string> {
      const { data, error } = await supabase.rpc('ouvrir_caisse', {
        p_tenant: tenantId,
        p_fond: openingFloat ?? null,
      });
      if (error) throw mapError(error, "La caisse n'a pas pu être ouverte");
      return data as string;
    },

    async declareCount(sessionId: string, amount: number): Promise<void> {
      const { error } = await supabase.rpc('declarer_comptage', {
        p_session: sessionId,
        p_montant: amount,
      });
      if (error) throw mapError(error, "Le comptage n'a pas pu être enregistré");
    },

    async requestRecount(sessionId: string, reason: string): Promise<void> {
      const { error } = await supabase.rpc('refaire_comptage', {
        p_session: sessionId,
        p_motif: reason,
      });
      if (error) throw mapError(error, 'La demande de comptage a échoué');
    },

    async preview(sessionId: string): Promise<CashPreview> {
      const { data, error } = await supabase.rpc('apercu_caisse', { p_session: sessionId });
      if (error) throw mapError(error, 'Aperçu de la caisse indisponible');
      const raw = (data ?? {}) as Record<string, unknown>;
      return {
        expected: num(raw.attendu),
        counted: num(raw.compte),
        variance: num(raw.ecart),
        cashAfterCount: Number(raw.especes_apres_comptage ?? 0),
      };
    },

    async close(
      sessionId: string,
      countedAmount: number | undefined,
      note: string | undefined,
    ): Promise<{ expected: number; counted: number; variance: number }> {
      const { data, error } = await supabase.rpc('cloturer_caisse', {
        p_session: sessionId,
        p_montant: countedAmount ?? null,
        p_note: note ?? null,
      });
      if (error) throw mapError(error, "La caisse n'a pas pu être clôturée");
      const raw = (data ?? {}) as Record<string, unknown>;
      return {
        expected: Number(raw.attendu),
        counted: Number(raw.compte),
        variance: Number(raw.ecart),
      };
    },

    async setDefaultFloat(tenantId: string, amount: number): Promise<void> {
      const { error } = await supabase.rpc('regler_fond_caisse', {
        p_tenant: tenantId,
        p_fond: amount,
      });
      if (error) throw mapError(error, "Le fond de caisse n'a pas pu être enregistré");
    },

    async listSessions(tenantId: string): Promise<CashSessionRow[]> {
      const { data, error } = await supabase.rpc('sessions_caisse', {
        p_tenant: tenantId,
        p_limite: 30,
      });
      if (error) throw mapError(error, 'Historique de caisse indisponible');
      return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        id: String(r.id),
        status: r.status as CashSessionRow['status'],
        openedAt: String(r.opened_at),
        openedByName: (r.opened_by_nom as string | null) ?? null,
        openingFloat: Number(r.opening_float),
        countedAt: (r.counted_at as string | null) ?? null,
        countedByName: (r.counted_by_nom as string | null) ?? null,
        countedAmount: num(r.counted_amount),
        closedAt: (r.closed_at as string | null) ?? null,
        closedByName: (r.closed_by_nom as string | null) ?? null,
        expectedAmount: num(r.expected_amount),
        variance: num(r.variance),
        closeNote: (r.close_note as string | null) ?? null,
      }));
    },
  };
}
