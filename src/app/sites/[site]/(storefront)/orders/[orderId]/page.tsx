'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { CenteredSkeleton } from '@/components/shared/CenteredSkeleton';
import { useTenant } from '@/contexts/TenantContext';
import { useTranslations, useLocale, useTimeZone } from 'next-intl';
import { useDisplayCurrency } from '@/contexts/CurrencyContext';
import { useCart } from '@/contexts/CartContext';
import { getCartItemKey } from '@/components/tenant/cart/CartItemsList';
import { remainingItemCapacity } from '@/lib/utils/cart-display';
import { fromMinorUnits } from '@/lib/utils/money';
import { formatCurrency } from '@/lib/utils/currency';
import { lineDetails, lineUnitTotal, parseLineModifiers } from '@/lib/utils/order-line-display';
import { planReorder } from '@/lib/utils/reorder-lines';
import { logger } from '@/lib/logger';
import { useStorefrontHref } from '@/lib/storefront-href';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Add01Icon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  Restaurant01Icon,
} from '@hugeicons/core-free-icons';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import Image from 'next/image';
import {
  amountLines,
  CLES_LIBELLE_STATUT,
  STATUTS_SERVIS,
  type OrderDetailData,
  type TrackedDetailRow,
} from '@/components/tenant/order-detail/order-detail-data';
import { AppNavBar } from '@/components/tenant/app-shell/AppNavBar';
import { OrderDetailAmounts } from '@/components/tenant/order-detail/OrderDetailAmounts';
import { OrderLoadError } from '@/components/tenant/client-orders/OrderLoadError';
import { useOnResume } from '@/hooks/useOnResume';

export default function OrderDetailPage() {
  const params = useParams();
  const orderId = typeof params.orderId === 'string' ? params.orderId : null;
  const { slug: tenantSlug, tenantId, tenant, orderingPaused } = useTenant();
  const href = useStorefrontHref(tenantSlug);
  const t = useTranslations('tenant');
  const locale = useLocale();
  const timeZone = useTimeZone();
  const router = useRouter();
  const { addToCart, items } = useCart();
  const { formatDisplayPrice } = useDisplayCurrency();
  const orderCurrency = tenant?.currency || 'XAF';
  const { toast } = useToast();
  const supabaseRef = useRef(createClient());

  const [order, setOrder] = useState<OrderDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [loadTick, setLoadTick] = useState(0);
  const [downloadingReceipt, setDownloadingReceipt] = useState(false);

  useEffect(() => {
    if (!orderId || !tenantId) return;
    let cancelled = false;
    supabaseRef.current
      .rpc('get_orders_for_tracking', { p_tenant_id: tenantId, p_order_ids: [orderId] })
      .then(
        ({ data, error }) => {
          if (cancelled) return;
          const row = ((data as unknown as TrackedDetailRow[] | null) || [])[0];
          // A failure is not a missing order; an order already shown stays on screen.
          setLoadError(!!error);
          if (error) {
            logger.warn('Order detail unavailable', { orderId });
          } else if (!row) {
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
              tax_amount: toMajor(row.tax_amount ?? 0),
              service_charge_amount: toMajor(row.service_charge_amount ?? 0),
              discount_amount: toMajor(row.discount_amount ?? 0),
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
        },
        (error: unknown) => {
          if (cancelled) return;
          logger.warn('Order detail unavailable', { orderId, error });
          setLoadError(true);
          setLoading(false);
        },
      );
    return () => {
      cancelled = true;
    };
  }, [orderId, tenantId, orderCurrency, loadTick]);

  const reload = () => {
    setLoadError(false);
    setLoading(true);
    setLoadTick((n) => n + 1);
  };

  // Back online / back on screen: read again, silently if the order is shown.
  useOnResume(() => {
    if (order) setLoadTick((n) => n + 1);
    else if (loadError) reload();
  });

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
    router.push(href('/cart'));
  }, [order, addToCart, items, tenantId, href, router, toast, t]);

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
          dateTime: new Date(order.created_at).toLocaleString(locale, {
            dateStyle: 'short',
            timeStyle: 'short',
            timeZone,
          }),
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
          extras: amountLines(order, subtotal).map(({ key, amount }) => ({
            label: t(key),
            amount,
          })),
          total: order.total + order.tip_amount,
        },
        {
          title: t('receiptTitle'),
          order: t('receiptOrder'),
          table: t('table'),
          phone: t('receiptPhone'),
          subtotal: t('subtotal'),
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
  }, [order, tenant, t, locale, timeZone, orderCurrency, subtotal, toast]);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center bg-white px-6">
        <CenteredSkeleton className="text-black/50" />
      </div>
    );
  }

  if (!order) {
    if (loadError) return <OrderLoadError onRetry={reload} />;
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 bg-white px-4 text-center">
        <p className="text-[var(--color-ink-muted)]">{t('orderNotFound')}</p>
        <Button asChild variant="outline" className="rounded-full">
          <Link href={href('/orders')} data-nav-dir="back">
            {t('backToMenu')}
          </Link>
        </Button>
      </div>
    );
  }

  const dateStr = new Date(order.created_at).toLocaleString(locale, {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  });

  return (
    <div
      className="h-full bg-[var(--color-surface-alt)]"
      style={{ paddingBottom: 'calc(96px + env(safe-area-inset-bottom, 0px))' }}
    >
      {/* TopBar */}
      <AppNavBar
        title={<span className="font-mono">{order.order_number}</span>}
        subtitle={dateStr}
        fallbackHref={href('/orders?history=true')}
      />

      <div className="mx-auto max-w-lg space-y-3 px-3 pt-3.5">
        {/* Status card */}
        <section className="flex items-center gap-3 rounded-[var(--radius-card)] border border-[var(--color-divider)] bg-white px-4 py-3.5">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-search)] ${isCancelled ? 'bg-[var(--color-promo)]/10' : 'bg-[var(--color-brand-light)]'}`}
          >
            {isCancelled ? (
              <HugeiconsIcon
                icon={CancelCircleIcon}
                size={20}
                strokeWidth={1.5}
                className="h-5 w-5 text-[var(--color-promo)]"
              />
            ) : isServed ? (
              <HugeiconsIcon
                icon={CheckmarkCircle02Icon}
                size={20}
                strokeWidth={1.5}
                className="h-5 w-5 text-[var(--color-brand-dark)]"
              />
            ) : (
              <HugeiconsIcon
                icon={Restaurant01Icon}
                size={20}
                strokeWidth={1.5}
                className="h-5 w-5 text-[var(--color-brand-dark)]"
              />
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
                      <HugeiconsIcon
                        icon={Restaurant01Icon}
                        size={16}
                        strokeWidth={1.5}
                        className="h-4 w-4 text-[var(--color-ink-soft)]"
                      />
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
                  <span className="whitespace-nowrap tabular-nums text-[14px] font-bold text-[var(--color-ink)]">
                    {formatDisplayPrice(lineUnitTotal(item.price, item.modifiers) * item.quantity)}
                  </span>
                )}
              </div>
            );
          })}
        </section>

        <OrderDetailAmounts
          amountsHidden={order.amountsHidden}
          subtotal={formatDisplayPrice(subtotal)}
          lines={amountLines(order, subtotal).map(({ key, amount }) => ({
            label: t(key),
            value: `${amount < 0 ? '- ' : ''}${formatDisplayPrice(Math.abs(amount))}`,
          }))}
          total={formatDisplayPrice(grandTotal)}
          downloadingReceipt={downloadingReceipt}
          onDownloadReceipt={handleDownloadReceipt}
        />
      </div>

      {/* CTA: reorder - sits above the in-flow bottom nav so its tabs stay
          tappable. The nav is h-16 (64px) PLUS its own safe-area-inset-bottom
          padding, so the offset must include the inset or the CTA overlaps the
          tab row on notched phones. Hidden while ordering is paused (end of
          trial): nothing could be sent. */}
      {!orderingPaused && (
        <div
          className="fixed inset-x-0 z-[60] border-t border-[var(--color-divider)] bg-white/95 px-3.5 pt-3 pb-4 backdrop-blur"
          style={{ bottom: 'calc(var(--app-tabbar-h) + env(safe-area-inset-bottom, 0px))' }}
        >
          <div className="mx-auto max-w-lg">
            <Button
              onClick={handleReorder}
              className="h-[54px] w-full justify-center gap-2 rounded-full bg-[var(--color-ink)] px-5 text-[15px] font-semibold text-white hover:bg-black"
            >
              <HugeiconsIcon
                icon={Add01Icon}
                size={16}
                strokeWidth={2.2}
                className="h-4 w-4 shrink-0"
              />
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
