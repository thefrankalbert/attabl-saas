import type { SupabaseClient } from '@supabase/supabase-js';
import { fromMinorUnits } from '@/lib/utils/money';
import { ServiceError } from './errors';

const PAGE_SIZE = 1000;
// Plafond de securite: 200 000 lignes. Au-dela, la requete s'arrete plutot que de tourner sans fin.
const MAX_PAGES = 200;

type Cell = string | number | boolean | null | undefined;

/**
 * Echappe une cellule CSV. Une cellule texte qui commence par = + - @ (ou une
 * tabulation) serait lue comme une formule par Excel: on la prefixe d'une
 * apostrophe. Les nombres ne sont jamais prefixes (un montant negatif reste un nombre).
 */
function cell(value: Cell): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  let text = typeof value === 'boolean' ? (value ? 'oui' : 'non') : value;
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Fichier CSV (separateur virgule, BOM pour qu'Excel lise l'UTF-8). */
export function toCsv(headers: string[], rows: Cell[][]): string {
  const lines = [headers, ...rows].map((r) => r.map(cell).join(','));
  return `﻿${lines.join('\r\n')}\r\n`;
}

/**
 * Export de la carte et des commandes d'un restaurant. Chaque requete filtre
 * par `tenant_id` (le client Supabase de session ajoute la RLS par-dessus).
 */
export function createDataExportService(supabase: SupabaseClient) {
  async function pages<T>(
    fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  ): Promise<T[]> {
    const all: T[] = [];
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const { data, error } = await fetchPage(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
      if (error) throw new ServiceError('Export impossible', 'INTERNAL', error);
      all.push(...(data ?? []));
      if (!data || data.length < PAGE_SIZE) break;
    }
    return all;
  }

  return {
    async menuCsv(tenantId: string): Promise<string> {
      const { data: tenant } = await supabase
        .from('tenants')
        .select('currency')
        .eq('id', tenantId)
        .maybeSingle();
      const items = await pages<{
        name: string;
        name_en: string | null;
        description: string | null;
        price: number;
        is_available: boolean;
        categories: { name: string } | { name: string }[] | null;
      }>((from, to) =>
        supabase
          .from('menu_items')
          .select('name, name_en, description, price, is_available, categories(name)')
          .eq('tenant_id', tenantId)
          .is('deleted_at', null)
          .order('created_at', { ascending: true })
          .range(from, to),
      );
      const categoryName = (c: (typeof items)[number]['categories']) =>
        (Array.isArray(c) ? c[0]?.name : c?.name) ?? '';
      return toCsv(
        [
          'Categorie',
          'Plat',
          'Nom anglais',
          'Description',
          `Prix (${tenant?.currency ?? ''})`,
          'Disponible',
        ],
        items.map((i) => [
          categoryName(i.categories),
          i.name,
          i.name_en,
          i.description,
          i.price,
          i.is_available,
        ]),
      );
    },

    async ordersCsv(tenantId: string): Promise<string> {
      const { data: tenant } = await supabase
        .from('tenants')
        .select('currency')
        .eq('id', tenantId)
        .maybeSingle();
      const currency = tenant?.currency ?? null;
      const orders = await pages<{
        order_number: string;
        created_at: string;
        status: string;
        service_type: string | null;
        table_number: string | null;
        customer_name: string | null;
        customer_phone: string | null;
        subtotal: number;
        discount_amount: number | null;
        tax_amount: number | null;
        service_charge_amount: number | null;
        tip_amount: number | null;
        total: number;
        payment_method: string | null;
        payment_status: string | null;
        paid_at: string | null;
      }>((from, to) =>
        supabase
          .from('orders')
          .select(
            'order_number, created_at, status, service_type, table_number, customer_name, customer_phone, subtotal, discount_amount, tax_amount, service_charge_amount, tip_amount, total, payment_method, payment_status, paid_at',
          )
          .eq('tenant_id', tenantId)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to),
      );
      const money = (minor: number | null) =>
        minor === null ? null : fromMinorUnits(minor, currency);
      return toCsv(
        [
          'Numero',
          'Date',
          'Statut',
          'Type',
          'Table',
          'Client',
          'Telephone',
          'Sous-total',
          'Remise',
          'Taxe',
          'Service',
          'Pourboire',
          'Total',
          'Moyen de paiement',
          'Paiement',
          'Date de paiement',
        ],
        orders.map((o) => [
          o.order_number,
          o.created_at,
          o.status,
          o.service_type,
          o.table_number,
          o.customer_name,
          o.customer_phone,
          money(o.subtotal),
          money(o.discount_amount),
          money(o.tax_amount),
          money(o.service_charge_amount),
          money(o.tip_amount),
          money(o.total),
          o.payment_method,
          o.payment_status,
          o.paid_at,
        ]),
      );
    },
  };
}
