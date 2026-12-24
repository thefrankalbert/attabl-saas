import { format } from 'date-fns';
import { buildTablePdf } from '@/lib/pdf/table-pdf';
import { formatCurrency } from '@/lib/utils/currency';

/** Reponse de GET /api/billing/export?format=table (memes lignes que le CSV). */
export interface BillingTableResponse {
  rows: string[][];
  truncated: boolean;
  currency: string;
  restaurantName: string;
  /** Nom de fichier sans extension (restaurant + contenu). */
  basename: string;
}

/**
 * Au-dela, le PDF (mis en page dans le navigateur, d'un bloc) figerait l'onglet
 * d'un telephone d'entree de gamme: mesure, 20 000 lignes = 910 pages et 41 Mo.
 * Le CSV, lui, porte tout l'historique.
 */
export const BILLING_PDF_MAX_ROWS = 2000;

export type BillingExportKind = 'orders' | 'menu';

export interface BillingPdfLabels {
  title: string;
  /** "Genere le {date}", deja rempli. */
  generatedOn: string;
  /** "{count} lignes", deja rempli. */
  count: string;
  /** Mention de troncature propre au contenu (commandes ou carte). */
  truncated: string;
  method: (value: string) => string;
  /** Pied de page traduit et libelle de la ligne de total. */
  footer: string;
  totalLabel: string;
  yes: string;
  no: string;
  columns: Record<string, string>;
  status: (value: string) => string;
  payment: (value: string) => string;
}

/**
 * PDF des commandes ou de la carte, depuis les lignes du serveur. Les montants
 * arrivent en unites MAJEURES (la route a deja converti les unites mineures):
 * ici on ne fait que les ecrire avec la devise du restaurant.
 */
export async function buildBillingPdf(
  kind: BillingExportKind,
  data: BillingTableResponse,
  labels: BillingPdfLabels,
  locale: string,
  /** Fuseau du restaurant (useTimeZone). */
  timeZone?: string,
) {
  const money = (v: string) => formatCurrency(Number(v), data.currency);
  const c = labels.columns;
  const orders = kind === 'orders';
  // Somme arrondie au centime: evite 0.1 + 0.2 en flottant.
  const sum = (i: number) =>
    Math.round(data.rows.reduce((t, r) => t + Number(r[i]), 0) * 100) / 100;
  const doc = await buildTablePdf({
    title: labels.title,
    footer: labels.footer,
    totals: orders
      ? [labels.totalLabel, '', '', '', '', ...[5, 6, 7].map((i) => money(String(sum(i))))]
      : undefined,
    restaurantName: data.restaurantName,
    meta: [labels.generatedOn, labels.count, ...(data.truncated ? [labels.truncated] : [])],
    columns: orders
      ? [
          { label: c.order },
          { label: c.date },
          { label: c.status },
          { label: c.payment },
          { label: c.method },
          { label: c.subtotal, align: 'right' },
          { label: c.tip, align: 'right' },
          { label: c.total, align: 'right' },
        ]
      : [
          { label: c.item },
          { label: c.category },
          { label: c.description },
          { label: c.price, align: 'right' },
          { label: c.available },
        ],
    rows: data.rows.map((r) =>
      orders
        ? [
            r[0],
            new Date(r[1]).toLocaleString(locale, {
              dateStyle: 'short',
              timeStyle: 'short',
              timeZone,
            }),
            labels.status(r[2]),
            r[3] ? labels.payment(r[3]) : '-',
            r[4] ? labels.method(r[4]) : '-',
            money(r[5]),
            money(r[6]),
            money(r[7]),
          ]
        : [r[0], r[1] || '-', r[2], money(r[3]), r[4] === 'oui' ? labels.yes : labels.no],
    ),
  });
  return { doc, filename: `${data.basename}-${format(new Date(), 'yyyyMMdd')}.pdf` };
}
