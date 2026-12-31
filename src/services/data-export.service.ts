import type { SupabaseClient } from '@supabase/supabase-js';
import { csvCell } from '@/lib/utils/csv';
import { fromMinorUnits } from '@/lib/utils/money';
import { ServiceError } from './errors';

/**
 * Export des commandes et de la carte d'un restaurant, en CSV.
 *
 * Sert au proprietaire depuis les Reglages tant que l'acces est ouvert, et
 * apres un gel d'essai (fenetre de 3 jours, lib/billing/trial-end-window.ts):
 * il repart avec ses donnees meme s'il ne paie pas. Lecture par le client de SESSION: la RLS reste un filet, chaque
 * requete filtre aussi par `tenant_id`.
 */

/** Lignes lues par page (plafond de l'API: 1 000). */
const PAGE_SIZE = 1000;
/** Plafond par export: au-dela, le fichier serait inutilisable sur un telephone. */
const MAX_ROWS = 20_000;

export type ExportKind = 'orders' | 'menu';

interface OrderRow {
  order_number: string | null;
  created_at: string;
  status: string;
  payment_status: string | null;
  payment_method: string | null;
  subtotal: number;
  tip_amount: number | null;
  total: number;
}

interface MenuRow {
  name: string;
  description: string | null;
  price: number;
  is_available: boolean;
  category: { name: string } | null;
}

/** Les memes lignes que le CSV, avant mise en forme: le PDF se fait cote client. */
export interface ExportTable {
  header: string[];
  rows: string[][];
  /** Plafond de lignes atteint: l'historique n'est pas complet. */
  truncated: boolean;
}

/** Rang de la date dans une ligne de commande. */
const DATE_COLUMN = 1;

/** `AAAA-MM-JJ HH:MM` a l'heure du restaurant: Excel le lit comme une date. */
function localDateTime(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleString('sv-SE', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone,
  });
}

function toCsv({ header, rows, truncated }: ExportTable): string {
  // Plafond atteint: la derniere ligne le dit, pour que personne ne croie
  // tenir l'historique complet.
  const all = [header, ...rows];
  if (truncated) all.push([`Export tronque: ${MAX_ROWS} lignes maximum`]);
  // BOM: Excel lit alors les accents en UTF-8.
  return '\uFEFF' + all.map((r) => r.map(csvCell).join(',')).join('\n');
}

export function createDataExportService(supabase: SupabaseClient) {
  async function readAll<T>(
    query: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>,
  ): Promise<{ rows: T[]; truncated: boolean }> {
    const rows: T[] = [];
    // Une ligne de plus que le plafond: c'est elle qui prouve la troncature.
    for (let from = 0; from <= MAX_ROWS; from += PAGE_SIZE) {
      const { data, error } = await query(from, from + PAGE_SIZE - 1);
      if (error) throw new ServiceError('Export impossible', 'INTERNAL', error);
      const page = (data ?? []) as T[];
      rows.push(...page);
      if (page.length < PAGE_SIZE) break;
    }
    return { rows: rows.slice(0, MAX_ROWS), truncated: rows.length > MAX_ROWS };
  }

  async function exportTable(
    tenantId: string,
    kind: ExportKind,
    currency: string,
  ): Promise<ExportTable> {
    // Montants des commandes: unites MINEURES en base.
    const amount = (minor: number | null) => String(fromMinorUnits(minor ?? 0, currency));

    if (kind === 'orders') {
      const { rows: orders, truncated } = await readAll<OrderRow>((from, to) =>
        supabase
          .from('orders')
          .select(
            'order_number, created_at, status, payment_status, payment_method, subtotal, tip_amount, total',
          )
          .eq('tenant_id', tenantId)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to),
      );
      return {
        header: [
          'Commande',
          'Date',
          'Statut',
          'Paiement',
          'Moyen de paiement',
          `Sous-total (${currency})`,
          `Pourboire (${currency})`,
          `Total (${currency})`,
        ],
        rows: orders.map((o) => [
          o.order_number ?? '',
          o.created_at,
          o.status,
          o.payment_status ?? '',
          o.payment_method ?? '',
          amount(o.subtotal),
          amount(o.tip_amount),
          amount(o.total),
        ]),
        truncated,
      };
    }

    const { rows: items, truncated } = await readAll<MenuRow>((from, to) =>
      supabase
        .from('menu_items')
        .select('name, description, price, is_available, category:categories(name)')
        .eq('tenant_id', tenantId)
        .is('deleted_at', null)
        .order('name', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to),
    );
    return {
      header: ['Article', 'Categorie', 'Description', `Prix (${currency})`, 'Disponible'],
      rows: items.map((i) => [
        i.name,
        i.category?.name ?? '',
        i.description ?? '',
        // Prix de la carte: unites MAJEURES (les montants des commandes sont mineurs).
        String(i.price),
        i.is_available ? 'oui' : 'non',
      ]),
      truncated,
    };
  }

  return {
    exportTable,
    async exportCsv(
      tenantId: string,
      kind: ExportKind,
      currency: string,
      timeZone: string,
    ): Promise<string> {
      const table = await exportTable(tenantId, kind, currency);
      // `exportTable` garde l'instant brut: le PDF le met en forme lui-meme.
      if (kind === 'orders') {
        for (const row of table.rows) row[DATE_COLUMN] = localDateTime(row[DATE_COLUMN], timeZone);
      }
      return toCsv(table);
    },
  };
}
