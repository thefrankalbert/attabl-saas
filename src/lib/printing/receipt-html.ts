import type { Order, Tenant } from '@/types/admin.types';
import type { PaymentSummary } from '@/services/payment.types';
import { remainingDue } from '@/services/payment.calc';
import { getCurrencySymbol } from '@/lib/utils/currency';
import { formatAmountMinor } from '@/lib/utils/money';
import { lineUnitMinor } from '@/lib/utils/order-line-display';
import {
  renderDocumentShell,
  renderBrandHeader,
  escapeHtml,
  paidOptionLabel,
} from './document-shell';

const SERVICE_LABELS: Record<string, string> = {
  dine_in: 'Sur place',
  takeaway: 'A emporter',
  delivery: 'Livraison',
  room_service: 'Room service',
};

const PAYMENT_LABELS: Record<string, string> = {
  cash: 'Espèces',
  card: 'Carte bancaire',
  mobile_money: 'Mobile money',
  wave: 'Wave',
  orange_money: 'Orange Money',
  moov_money: 'Moov Money',
  mtn_momo: 'MTN MoMo',
  free_money: 'Free Money',
};

/** Receipt-specific styles layered on top of the shared document shell. */
const RECEIPT_CSS = `
  .r-eyebrow { text-align: center; margin-top: 12px; }
  .r-number { text-align: center; font-size: 20px; font-weight: 800; letter-spacing: -0.02em; margin-top: 2px; }
  .r-meta { margin-top: 14px; }
  .r-meta__row { display: flex; justify-content: space-between; align-items: baseline; padding: 3px 0; }
  .r-meta__label { font-size: 11px; color: var(--muted); }
  .r-meta__value { font-size: 12px; font-weight: 600; color: var(--ink); font-variant-numeric: tabular-nums; }
  .r-section-label { font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.07em; color: var(--faint); margin-bottom: 6px; }
  .r-item { display: flex; align-items: baseline; gap: 8px; padding: 5px 0; }
  .r-item__qty { min-width: 22px; font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .r-item__name { flex: 1; font-size: 12px; line-height: 1.35; }
  .r-item__price { font-size: 12px; font-weight: 600; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .r-item__detail { font-size: 10px; color: var(--muted); padding: 1px 0 1px 30px; line-height: 1.4; }
  .r-item__detail--mod { color: var(--accent); }
  .r-bd { display: flex; justify-content: space-between; font-size: 11px; color: var(--muted); padding: 2px 0; }
  .r-bd--discount { color: var(--neg); }
  .r-bd--tip { color: var(--pos); }
  .r-bd span:last-child { font-variant-numeric: tabular-nums; }
  .r-total { display: flex; justify-content: space-between; align-items: baseline; padding: 10px 0 2px; }
  .r-total__label { font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; }
  .r-total__amount { font-size: 22px; font-weight: 800; font-variant-numeric: tabular-nums; letter-spacing: -0.01em; }
  .r-total__currency { font-size: 12px; font-weight: 600; color: var(--faint); margin-left: 4px; }
  .r-pay { text-align: center; padding: 4px 0; }
  .r-pay__badge { display: inline-block; font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); background: var(--subtle); border: 1px solid var(--line); border-radius: 999px; padding: 4px 12px; }
  .r-tender { padding: 3px 0; }
  .r-tender__row { display: flex; justify-content: space-between; font-size: 12px; font-variant-numeric: tabular-nums; }
  .r-tender__ref { font-size: 10px; color: var(--muted); }
  .r-tender--refunded { color: var(--neg); }
  .r-tender--net { font-weight: 700; }
  .r-footer { text-align: center; padding-top: 8px; }
  .r-footer__thanks { font-size: 13px; font-weight: 600; }
  .r-footer__url { font-size: 10px; color: var(--faint); margin-top: 2px; }
  .r-footer__powered { margin-top: 10px; }
`;

/**
 * Genere le HTML d'un recu client premium (imprimante thermique 80mm),
 * aligne sur le langage visuel du dashboard via le shell de document partage.
 */
export function generateReceiptHTML(
  order: Order,
  tenant: Tenant,
  summary?: Pick<PaymentSummary, 'tenders' | 'due' | 'paymentStatus'>,
  timeZone?: string,
): string {
  const currency = tenant.currency || 'XAF';
  const currencySymbol = getCurrencySymbol(currency);
  const items = order.items || [];

  const created = new Date(order.created_at);
  const orderDate = created.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone,
  });
  const orderTime = created.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  });
  const serviceLabel = SERVICE_LABELS[order.service_type || 'dine_in'] || 'Sur place';

  // --- Items (item.price is price_at_order, integer MINOR units) ---
  const itemsHTML = items
    .map((item) => {
      const lineTotal = lineUnitMinor(item, currency) * item.quantity;
      let row = `<div class="r-item">
        <span class="r-item__qty doc-num">${item.quantity}x</span>
        <span class="r-item__name">${escapeHtml(item.name)}</span>
        <span class="r-item__price">${formatAmountMinor(lineTotal, currency)}</span>
      </div>`;
      if (item.notes) row += `<div class="r-item__detail">${escapeHtml(item.notes)}</div>`;
      if (item.customer_notes)
        row += `<div class="r-item__detail">Note : ${escapeHtml(item.customer_notes)}</div>`;
      if (item.modifiers && Array.isArray(item.modifiers)) {
        for (const m of item.modifiers) {
          row += `<div class="r-item__detail r-item__detail--mod">${paidOptionLabel(m, currency)}</div>`;
        }
      }
      return row;
    })
    .join('');

  // --- Breakdown ---
  const subtotal = order.subtotal || order.total_price || order.total || 0;
  const taxAmount = order.tax_amount || 0;
  const serviceCharge = order.service_charge_amount || 0;
  const discount = order.discount_amount || 0;
  const tipAmount = order.tip_amount || 0;
  const total = order.total || order.total_price || subtotal;

  const bd: string[] = [
    `<div class="r-bd"><span>Sous-total</span><span>${formatAmountMinor(subtotal, currency)}</span></div>`,
  ];
  if (taxAmount > 0)
    bd.push(
      `<div class="r-bd"><span>TVA</span><span>${formatAmountMinor(taxAmount, currency)}</span></div>`,
    );
  if (serviceCharge > 0)
    bd.push(
      `<div class="r-bd"><span>Service</span><span>${formatAmountMinor(serviceCharge, currency)}</span></div>`,
    );
  if (discount > 0)
    bd.push(
      `<div class="r-bd r-bd--discount"><span>Reduction</span><span>-${formatAmountMinor(discount, currency)}</span></div>`,
    );
  if (tipAmount > 0)
    bd.push(
      `<div class="r-bd r-bd--tip"><span>Pourboire</span><span>+${formatAmountMinor(tipAmount, currency)}</span></div>`,
    );

  // --- Meta ---
  const metaRows: Array<[string, string]> = [
    ['Date', orderDate],
    ['Heure', orderTime],
  ];
  if (order.table_number) metaRows.push(['Table', String(order.table_number)]);
  metaRows.push(['Service', serviceLabel]);
  if (order.room_number) metaRows.push(['Chambre', String(order.room_number)]);
  if (order.customer_name) metaRows.push(['Client', order.customer_name]);
  const metaHTML = metaRows
    .map(
      ([label, value]) =>
        `<div class="r-meta__row"><span class="r-meta__label">${escapeHtml(label)}</span><span class="r-meta__value">${escapeHtml(value)}</span></div>`,
    )
    .join('');

  const paymentLabel = order.payment_method
    ? PAYMENT_LABELS[order.payment_method] || order.payment_method
    : '';
  // Registre des versements: une ligne par mouvement, dans l'ordre. Un
  // remboursement est une ligne de compensation (montant en moins), pas un
  // versement annule. Sans registre (commande jamais encaissee en caisse), on
  // garde le badge du dernier moyen.
  const sorted = [...(summary?.tenders ?? [])].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
  const paid = sorted.filter((x) => x.status === 'completed').reduce((n, x) => n + x.amount, 0);
  const refundedTotal = sorted
    .filter((x) => x.status === 'refunded')
    .reduce((n, x) => n + x.amount, 0);
  const net = paid - refundedTotal;
  // Meme regle que la caisse et la base (remainingDue) : une note soldee ne
  // doit plus rien, meme remboursee en partie (constat M5) ; une note payee en
  // partie doit du - net. Le du vient du registre (pourboire compris).
  const remaining =
    summary && summary.paymentStatus === 'partial' ? remainingDue({ ...summary, net }) : 0;
  const tenderRow = (label: string, value: string, cls = '') =>
    `<div class="r-tender${cls}"><div class="r-tender__row"><span>${escapeHtml(label)}</span><span>${value}</span></div></div>`;
  const tendersHTML = sorted
    .map((tender) => {
      const label = PAYMENT_LABELS[tender.method] || tender.method;
      const refunded = tender.status === 'refunded';
      const ref = tender.reference
        ? `<div class="r-tender__ref">Réf. ${escapeHtml(tender.reference)}</div>`
        : '';
      // Especes : somme remise et monnaie rendue (calculee, "Rendu 0" a
      // l'appoint). Jamais sur un remboursement.
      const cash =
        !refunded && tender.cashTendered != null
          ? `<div class="r-tender__ref r-tender__row"><span>Remis</span><span>${formatAmountMinor(tender.cashTendered, currency)}</span></div><div class="r-tender__ref r-tender__row"><span>Rendu</span><span>${formatAmountMinor(tender.cashTendered - tender.amount, currency)}</span></div>`
          : '';
      return `<div class="r-tender${refunded ? ' r-tender--refunded' : ''}"><div class="r-tender__row"><span>${escapeHtml(refunded ? `Remboursement (${label})` : label)}</span><span>${refunded ? '-' : ''}${formatAmountMinor(tender.amount, currency)}</span></div>${ref}${cash}</div>`;
    })
    .concat(
      sorted.length > 0 && refundedTotal > 0
        ? [tenderRow('Net payé', formatAmountMinor(net, currency), ' r-tender--net')]
        : [],
      remaining > 0 ? [tenderRow('Reste à payer', formatAmountMinor(remaining, currency))] : [],
    )
    .join('');
  const tenantUrl = tenant.slug ? `${tenant.slug}.attabl.com` : '';
  const numberLabel =
    order.order_number || (order.table_number ? `Table ${order.table_number}` : ' - ');

  const body = `
    ${renderBrandHeader({ name: tenant.name, logoUrl: tenant.logo_url, address: tenant.address, phone: tenant.phone }, 'center')}

    <div class="r-eyebrow doc-eyebrow">Recu</div>
    <div class="r-number doc-num">${escapeHtml(numberLabel)}</div>

    <div class="r-meta">${metaHTML}</div>

    <hr class="doc-hr" style="margin:14px 0;" />

    <div class="r-section-label">Articles</div>
    ${itemsHTML}

    <hr class="doc-hr" style="margin:12px 0;" />

    ${bd.join('')}

    <hr class="doc-hr--strong" style="margin:12px 0;" />

    <div class="r-total">
      <span class="r-total__label">Total</span>
      <span><span class="r-total__amount">${formatAmountMinor(total + tipAmount, currency)}</span><span class="r-total__currency">${escapeHtml(currencySymbol)}</span></span>
    </div>

    ${tendersHTML ? `<hr class="doc-hr" style="margin:12px 0;" /><div class="r-section-label">Paiements</div>${tendersHTML}` : paymentLabel ? `<hr class="doc-hr" style="margin:12px 0;" /><div class="r-pay"><span class="r-pay__badge">${escapeHtml(paymentLabel)}</span></div>` : ''}

    <hr class="doc-hr" style="margin:12px 0;" />

    <div class="r-footer">
      <div class="r-footer__thanks">Merci pour votre visite</div>
      ${tenantUrl ? `<div class="r-footer__url">${escapeHtml(tenantUrl)}</div>` : ''}
      <div class="r-footer__powered doc-footer">Powered by ATTABL</div>
    </div>
  `;

  return renderDocumentShell({
    format: 'thermal80',
    title: `Recu - ${numberLabel}`,
    body,
    css: RECEIPT_CSS,
  });
}
