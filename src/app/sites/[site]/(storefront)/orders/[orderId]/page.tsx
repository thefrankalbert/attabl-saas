'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { CenteredSkeleton } from '@/components/shared/CenteredSkeleton';
import { useTenant } from '@/contexts/TenantContext';
import { useTranslations, useLocale } from 'next-intl';
import { useDisplayCurrency } from '@/contexts/CurrencyContext';
import { useCart } from '@/contexts/CartContext';
import { getCartItemKey } from '@/components/tenant/cart/CartItemsList';
import { remainingItemCapacity } from '@/lib/utils/cart-display';
import { fromMinorUnits } from '@/lib/utils/money';
import { formatCurrency } from '@/lib/utils/currency';
import { lineDetails, lineUnitTotal, parseLineModifiers } from '@/lib/utils/order-line-display';
import { planReorder } from '@/lib/utils/reorder-lines';
import { logger } from '@/lib/logger';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import {
  ArrowLeft,
  CheckCircle2,
  Plus,
  Utensils,
  Loader2,
  Receipt,
  ChevronRight,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { PriceStacked } from '@/components/tenant/PriceStacked';
import Image from 'next/image';
import {
  CLES_LIBELLE_STATUT,
  STATUTS_SERVIS,
  type OrderDetailData,
  type TrackedDetailRow,
} from '@/components/tenant/order-detail/order-detail-data';
import { TOUCH_EXTEND_3 } from '@/components/tenant/touch-zone';

export default function OrderDetailPage() {
  const params = useParams();
  const orderId = typeof params.orderId === 'string' ? params.orderId : null;
  const { slug: tenantSlug, tenantId, tenant, orderingPaused } = useTenant();
  const t = useTranslations('tenant');
  const locale = useLocale();
  const dateLocale = locale.startsWith('fr') ? fr : undefined;
  const router = useRouter();
  const { addToCart, items } = useCart();
  const { formatDisplayPrice } = useDisplayCurrency();
  const orderCurrency = tenant?.currency || 'XAF';
  const { toast } = useToast();
  const supabaseRef = useRef(createClient());

  const [order, setOrder] = useState<OrderDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloadingReceipt, setDownloadingReceipt] = useState(false);

  useEffect(() => {
    if (!orderId || !tenantId) return;
    let cancelled = false;
    supabaseRef.current
      .rpc('get_orders_for_tracking', { p_tenant_id: tenantId, p_order_ids: [orderId] })
      .then(({ data, error }) => {
        if (cancelled) return;
        const row = ((data as unknown as TrackedDetailRow[] | null) || [])[0];
        if (error || !row) {
          logger.warn('Order detail not found', { orderId });
        } else {
          // Order money columns are integer MINOR units; convert to major at the
          // boundary (order base currency = tenant currency) so formatDisplayPrice
          // and the reorder->cart path (which use major) keep working. Identity for XAF.
          const toMajor = (minor: number) => fromMinorUnits(minor, orderCurrency);
          setOrder({
            id: row.id,
            order_number: row.order_number,
            table_number: row.table_number,
            status: row.status,
            total: toMajor(row.total ?? 0),
            subtotal: row.subtotal != null ? toMajor(row.subtotal) : null,
            tip_amount: toMajor(row.tip_amount ?? 0),
            // Lot 2 des roles (C.8) : 24 heures apres la commande, la base ne rend plus
            // les montants a qui presente son identifiant (ils arrivent a NULL).
            amountsHidden: row.total === null,
            created_at: row.created_at,
            items: (row.order_items || []).map((oi) => ({
              name: oi.item_name,
              quantity: oi.quantity,
              price: toMajor(oi.price_at_order ?? 0),
              menu_item_id: oi.menu_item_id ?? undefined,
              image_url: oi.image_url ?? null,
              modifiers: parseLineModifiers(oi.modifiers),
              notes: oi.customer_notes ?? null,
            })),
          });
        }
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [orderId, tenantId, orderCurrency]);

  const subtotal = order
    ? (order.subtotal ??
      order.items.reduce((s, i) => s + lineUnitTotal(i.price, i.modifiers) * i.quantity, 0))
    : 0;
  const grandTotal = order ? order.total + order.tip_amount : 0;
  const isCancelled = order?.status === 'cancelled';
  const isServed = !!order && STATUTS_SERVIS.has(order.status);
  // Cle dynamique: un statut inconnu (schema qui evolue) retombe sur "en
  // attente" plutot que d'annoncer a tort une commande servie.
  const statusLabel = order
    ? t(CLES_LIBELLE_STATUT[order.status] ?? 'statusPending')
    : t('statusPending');

  const handleReorder = useCallback(async () => {
    if (!order || !tenantId) return;
    const plan = await planReorder(supabaseRef.current, tenantId, order.items);
    if (!plan) {
      toast({ title: t('reorderUnavailable'), variant: 'destructive' });
      return;
    }
    for (const line of plan.lines) {
      const existingQty =
        items.find((l) => getCartItemKey(l) === getCartItemKey(line))?.quantity ?? 0;
      const toAdd = Math.min(line.quantity, remainingItemCapacity(existingQty));
      if (toAdd > 0) addToCart({ ...line, quantity: toAdd }, tenantId, true);
    }
    if (plan.toChooseAgain.length > 0) {
      toast({ title: t('reorderChooseAgain', { items: plan.toChooseAgain.join(', ') }) });
    }
    router.push(`/sites/${tenantSlug}/cart`);
  }, [order, addToCart, items, tenantId, tenantSlug, router, toast, t]);

  const handleDownloadReceipt = useCallback(async () => {
    if (!order) return;
    setDownloadingReceipt(true);
    try {
      const [{ jsPDF }, { buildReceiptPdf }] = await Promise.all([
        import('jspdf'),
        import('@/lib/receipt/receipt-pdf'),
      ]);
      const doc = buildReceiptPdf(
        jsPDF,
        {
          restaurantName: tenant?.name ?? t('menuTitle'),
          // La ville n'est ajoutee que si l'adresse ne la contient pas deja.
          address:
            [
              tenant?.address,
              tenant?.city && !tenant?.address?.includes(tenant.city) ? tenant.city : null,
            ]
              .filter(Boolean)
              .join(', ') || null,
          phone: tenant?.phone ?? null,
          orderNumber: order.order_number,
          dateTime: format(new Date(order.created_at), 'dd/MM/yyyy HH:mm', { locale: dateLocale }),
          table: order.table_number,
          lines: order.items.map((i) => {
            const details = lineDetails(i.notes, i.modifiers);
            return {
              name: details.length > 0 ? `${i.name} (${details.join(', ')})` : i.name,
              quantity: i.quantity,
              unitPrice: lineUnitTotal(i.price, i.modifiers),
            };
          }),
          subtotal,
          total: order.total,
          tip: order.tip_amount,
        },
        {
          title: t('receiptTitle'),
          order: t('receiptOrder'),
          table: t('table'),
          phone: t('receiptPhone'),
          subtotal: t('subtotal'),
          adjustments: t('receiptAdjustments'),
          tip: t('tip'),
          total: t('total'),
          thanks: t('receiptThanks'),
        },
        // Devise de la COMMANDE (un justificatif), pas celle choisie a l'ecran.
        (n: number) => formatCurrency(n, orderCurrency),
      );
      doc.save(`recu_${order.order_number}.pdf`);
      toast({ title: t('receiptDownloaded') });
    } catch (err) {
      logger.error('Failed to generate receipt PDF', err);
      toast({ title: t('receiptError'), variant: 'destructive' });
    } finally {
      setDownloadingReceipt(false);
    }
  }, [order, tenant, t, dateLocale, orderCurrency, subtotal, toast]);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center bg-white px-6">
        <CenteredSkeleton className="text-black/50" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 bg-white px-4 text-center">
        <p className="text-[var(--color-ink-muted)]">{t('orderNotFound')}</p>
        <Button asChild variant="outline" className="rounded-full">
          <Link href={`/sites/${tenantSlug}/orders`}>{t('backToMenu')}</Link>
        </Button>
      </div>
    );
  }

  const dateStr = format(new Date(order.created_at), 'dd MMM - HH:mm', { locale: dateLocale });

  return (
    <div
      className="h-full bg-[var(--color-surface-alt)]"
      style={{ paddingBottom: 'calc(96px + env(safe-area-inset-bottom, 0px))' }}
    >
      {/* TopBar */}
      <div className="sticky top-0 z-40 border-b border-[var(--color-divider)] bg-white">
        <div className="mx-auto flex max-w-lg items-center gap-2.5 px-[14px] py-3">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => router.push(`/sites/${tenantSlug}/orders?history=true`)}
            aria-label={t('ariaGoBack')}
            className={`h-[38px] w-[38px] shrink-0 rounded-full bg-[var(--color-surface-alt)] text-[var(--color-ink)] relative ${TOUCH_EXTEND_3}`}
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-mono text-[16px] font-semibold tracking-[-0.2px] text-[var(--color-ink)]">
              {order.order_number}
            </h1>
            <div className="text-[11.5px] text-[var(--color-ink-muted)]">{dateStr}</div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-lg space-y-3 px-3 pt-3.5">
        {/* Status card */}
        <section className="flex items-center gap-3 rounded-[var(--radius-card)] border border-[var(--color-divider)] bg-white px-4 py-3.5">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-search)] ${isCancelled ? 'bg-[var(--color-promo)]/10' : 'bg-[var(--color-brand-light)]'}`}
          >
            {isCancelled ? (
              <XCircle className="h-5 w-5 text-[var(--color-promo)]" />
            ) : isServed ? (
              <CheckCircle2 className="h-5 w-5 text-[var(--color-brand-dark)]" />
            ) : (
              <Utensils className="h-5 w-5 text-[var(--color-brand-dark)]" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-semibold text-[var(--color-ink)]">
              {isCancelled
                ? t('orderCancelledTitle')
                : isServed
                  ? t('orderServedTitle')
                  : t('orderSent')}
            </div>
            {order.table_number && (
              <div className="mt-px text-[11.5px] text-[var(--color-ink-muted)]">
                {t('table')} {order.table_number}
              </div>
            )}
          </div>
          <span
            className={`inline-flex items-center rounded-[var(--radius-tag)] px-2 py-[3px] text-[10.5px] font-semibold ${isCancelled ? 'bg-[var(--color-promo)]/10 text-[var(--color-promo)]' : 'bg-[var(--color-brand-light)] text-[var(--color-brand-dark)]'}`}
          >
            {statusLabel}
          </span>
        </section>

        {/* Items */}
        <section className="rounded-[var(--radius-card)] border border-[var(--color-divider)] bg-white px-4">
          {order.items.map((item, idx) => {
            const hasImg = item.image_url && !item.image_url.includes('placeholder');
            return (
              <div
                key={idx}
                className="flex items-center gap-3 border-b border-[var(--color-divider)] py-3 last:border-b-0"
              >
                <div className="relative h-[46px] w-[46px] shrink-0 overflow-hidden rounded-[var(--radius-search)] border border-[var(--color-divider)] bg-[var(--color-surface-alt)]">
                  {hasImg ? (
                    <Image
                      src={item.image_url!}
                      alt={item.name}
                      fill
                      sizes="46px"
                      className="object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center">
                      <Utensils className="h-4 w-4 text-[var(--color-ink-soft)]" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold tracking-[-0.2px] text-[var(--color-ink)]">
                    {item.name}
                  </div>
                  {lineDetails(item.notes, item.modifiers).map((detail) => (
                    <div
                      key={detail}
                      className="truncate text-[11.5px] text-[var(--color-ink-soft)]"
                    >
                      {detail}
                    </div>
                  ))}
                  <div className="mt-px text-[11.5px] text-[var(--color-ink-muted)]">
                    {t('quantityLabel')} - {item.quantity}
                  </div>
                </div>
                {!order.amountsHidden && (
                  <PriceStacked
                    value={formatDisplayPrice(
                      lineUnitTotal(item.price, item.modifiers) * item.quantity,
                    )}
                    numClass="text-[14px] font-bold text-[var(--color-ink)]"
                  />
                )}
              </div>
            );
          })}
        </section>

        {/* Summary. Montants non rendus (plus de 24 heures) : une phrase, pas un "0". */}
        {order.amountsHidden && (
          <p className="rounded-[var(--radius-card)] border border-[var(--color-divider)] bg-white px-4 py-3.5 text-[13px] text-[var(--color-ink-muted)]">
            {t('amountsHiddenAfterDay')}
          </p>
        )}
        {!order.amountsHidden && (
          <>
            <section className="rounded-[var(--radius-card)] border border-[var(--color-divider)] bg-white px-4 py-3.5">
              <div className="flex items-center justify-between py-[5px]">
                <span className="text-[13px] text-[var(--color-ink-muted)]">{t('subtotal')}</span>
                <PriceStacked
                  value={formatDisplayPrice(subtotal)}
                  numClass="text-[13px] font-medium text-[var(--color-ink-2)]"
                />
              </div>
              <div className="mt-1 border-t border-[var(--color-divider)] pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-[14px] font-semibold tracking-[-0.2px] text-[var(--color-ink)]">
                    {t('total')}
                  </span>
                  <PriceStacked
                    value={formatDisplayPrice(grandTotal)}
                    numClass="text-[18px] font-bold text-[var(--color-ink)]"
                  />
                </div>
              </div>
            </section>

            {/* Receipt download */}
            <Button
              variant="ghost"
              onClick={handleDownloadReceipt}
              disabled={downloadingReceipt}
              className="flex h-auto w-full items-center justify-start gap-3 rounded-[var(--radius-card)] border border-[var(--color-divider)] bg-white px-4 py-3.5 hover:bg-[var(--color-surface-alt)]"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-search)] bg-[var(--color-surface-alt)]">
                {downloadingReceipt ? (
                  <Loader2 className="h-[18px] w-[18px] animate-spin text-[var(--color-ink-muted)]" />
                ) : (
                  <Receipt className="h-[18px] w-[18px] text-[var(--color-ink-2)]" />
                )}
              </span>
              <span className="flex-1 text-left text-[13.5px] font-semibold text-[var(--color-ink)]">
                {t('downloadReceipt')}
              </span>
              <ChevronRight className="h-[18px] w-[18px] shrink-0 text-[var(--color-ink-soft)]" />
            </Button>
          </>
        )}
      </div>

      {/* CTA: reorder - sits above the in-flow bottom nav so its tabs stay
          tappable. The nav is h-16 (64px) PLUS its own safe-area-inset-bottom
          padding, so the offset must include the inset or the CTA overlaps the
          tab row on notched phones. Hidden while ordering is paused (end of
          trial): nothing could be sent. */}
      {!orderingPaused && (
        <div
          className="fixed inset-x-0 z-[60] border-t border-[var(--color-divider)] bg-white/95 px-3.5 pt-3 pb-4 backdrop-blur"
          style={{ bottom: 'calc(4rem + env(safe-area-inset-bottom, 0px))' }}
        >
          <div className="mx-auto max-w-lg">
            <Button
              onClick={handleReorder}
              className="h-[54px] w-full justify-center gap-2 rounded-full bg-[var(--color-ink)] px-5 text-[15px] font-semibold text-white hover:bg-black"
            >
              <Plus className="h-4 w-4 shrink-0" strokeWidth={2.2} />
              <span className="min-w-0 truncate">{t('reorderShort')}</span>
              {!order.amountsHidden && (
                <span className="shrink-0">- {formatDisplayPrice(subtotal)}</span>
              )}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
