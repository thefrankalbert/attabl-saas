'use client';

import { useCart, type CartItem } from '@/contexts/CartContext';
import { useTenant } from '@/contexts/TenantContext';
import { useDisplayCurrency } from '@/contexts/CurrencyContext';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  AlertCircleIcon,
  ArrowLeft01Icon,
  ArrowLeft02Icon,
  ArrowRight01Icon,
  ArrowRight02Icon,
  Cancel01Icon,
  ChefHatIcon,
  Loading03Icon,
  PauseCircleIcon,
  ShoppingBag01Icon,
} from '@hugeicons/core-free-icons';
import Link from 'next/link';
import { useState, useCallback, useRef, useMemo, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { logger } from '@/lib/logger';
import { parseDepth, withDepth } from '@/lib/nav-depth';
import { useStorefrontHref } from '@/lib/storefront-href';
import { submitOrder } from '@/lib/offline/submit-order';
import { rememberOrderId } from '@/lib/offline/guest-outcome';
import { roundForCurrency } from '@/lib/utils/money';
import { useTranslations, useLocale } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useCartSuggestions, type UpsellItem } from '@/hooks/useCartSuggestions';
import { CartItemsList, getCartItemKey } from '@/components/tenant/cart/CartItemsList';
import { remainingItemCapacity } from '@/lib/utils/cart-display';
import {
  clearScannedTable,
  readScannedTable,
  readScannedTableToken,
  useScannedTable,
} from '@/hooks/useScannedTable';
import { getDeviceId } from '@/lib/device-id';
import { UpsellSection } from '@/components/tenant/cart/UpsellSection';
import { PromoSection } from '@/components/tenant/cart/PromoSection';
import { TipSection, type TipPreset } from '@/components/tenant/cart/TipSection';
import { OrderSummary } from '@/components/tenant/cart/OrderSummary';
import { TakeawayLine } from '@/components/tenant/cart/TakeawayLine';
import { AppNavBar } from '@/components/tenant/app-shell/AppNavBar';
import { useAppShell } from '@/components/tenant/app-shell/app-shell-context';
import { QueuedOrderScreen } from '@/components/tenant/client-orders/QueuedOrderScreen';

const NOTES_MAX_LENGTH = 200;

/**
 * Commande en file decrite par l'adresse. L'attente garde l'entree d'historique
 * du panier : au retour arriere, Next remonte CETTE page a l'adresse de l'attente.
 */
function queuedOrderFromAddress(): { ref: string | null; checking: boolean } | null {
  if (typeof window === 'undefined') return null;
  const { pathname, search } = window.location;
  const params = new URLSearchParams(search);
  if (!pathname.endsWith('/order-confirmed') || params.get('queued') !== '1') return null;
  return { ref: params.get('ref'), checking: params.get('check') === '1' };
}

function mapCartItemsForOrderApi(items: CartItem[]) {
  return items.map((item) => ({
    id: item.id,
    name: item.name,
    name_en: item.name_en ?? undefined,
    price: item.price,
    quantity: item.quantity,
    category_name: item.category_name ?? undefined,
    selectedOption: item.selectedOption ?? undefined,
    selectedVariant: item.selectedVariant ?? undefined,
    modifiers: item.modifiers && item.modifiers.length > 0 ? item.modifiers : undefined,
    customerNotes: item.customerNotes || undefined,
  }));
}

export default function CartPage() {
  const {
    items,
    updateQuantity,
    removeFromCart,
    addToCart,
    clearCart,
    notes,
    setNotes,
    currentRestaurantId,
    subtotal,
    taxAmount,
    serviceChargeAmount,
    discountAmount,
    grandTotal,
    enableTax,
    enableServiceCharge,
    taxRate,
    serviceChargeRate,
    currencyCode,
    appliedCoupon,
    couponRevalidationError,
    couponPending,
    applyCoupon,
    removeCoupon,
  } = useCart();
  const { slug: tenantSlug, tenant, orderingPaused, tipsEnabled } = useTenant();

  const tableNum = useScannedTable(tenantSlug);
  const { formatDisplayPrice, resolveAndFormatPrice, displayCurrency } = useDisplayCurrency();
  const t = useTranslations('tenant');
  const locale = useLocale();
  // Les refus du serveur sont rediges en francais. Un client en anglais voyait
  // donc un message francais (audit du 2026-11-14): hors francais, on affiche
  // le message traduit generique.
  const serverMessage = (message?: string | null) =>
    message && locale.startsWith('fr') ? message : t('orderError');
  const router = useRouter();
  const { goBack } = useAppShell();
  const language = locale.startsWith('en') ? 'en' : 'fr';
  const href = useStorefrontHref(tenantSlug);
  const menuPath = href('/menu');

  // States
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // D5: la table n'est pas prouvee (QR sans jeton, table inconnue). On ne bascule
  // JAMAIS a emporter en silence : le convive choisit (bouton sous l'erreur).
  const [offerTakeaway, setOfferTakeaway] = useState(false);
  const [previewErrors, setPreviewErrors] = useState<string[]>([]);
  const validationErrors = items.length === 0 ? [] : previewErrors;

  // Tip
  const [tipPreset, setTipPreset] = useState<TipPreset>(0);
  const [customTipInput, setCustomTipInput] = useState<string>('');
  const [tipOpen, setTipOpen] = useState(false);

  // Notes
  const [notesOpen, setNotesOpen] = useState(false);
  // While the kitchen-note textarea is focused, the floating confirm CTA is
  // hidden: on iOS the soft keyboard shifts `position: fixed` onto the visual
  // viewport, so the CTA otherwise lands on top of the note field and makes it
  // unusable. It reappears on blur, before the user confirms.
  const [noteFocused, setNoteFocused] = useState(false);

  // Promo
  const [promoInput, setPromoInput] = useState<string>('');
  const [promoError, setPromoError] = useState<string | null>(null);
  const [promoApplying, setPromoApplying] = useState(false);
  const [promoJustApplied, setPromoJustApplied] = useState(false);
  const [promoOpen, setPromoOpen] = useState(false);

  // Commande en file : l'attente s'affiche ICI, sans rien charger (reseau coupe,
  // une navigation echouerait). L'onglet Panier rouvre ensuite le panier.
  const [queuedOrder, setQueuedOrder] = useState(queuedOrderFromAddress);
  const pathname = usePathname();
  useEffect(() => {
    if (pathname?.endsWith('/cart')) setQueuedOrder(null);
  }, [pathname]);

  const submitLock = useRef(false);
  // Idempotency key for the order POST. Minted lazily, reused across retries of
  // the very same order body (so a lost-response retry dedupes server-side),
  // reset on success. The server answers a known key without reading the body:
  // a changed order (dish, quantity, table, tip, promo) must get a fresh one.
  const clientRequestRef = useRef<{ id: string; print: string } | null>(null);
  const promoTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (promoTimeoutRef.current) clearTimeout(promoTimeoutRef.current);
    };
  }, []);

  const applyPreviewResult = useCallback(
    (data: {
      valid?: boolean;
      issues?: Array<{ message: string; removeFromCart?: boolean; itemId?: string }>;
      invalidItemIds?: string[];
      error?: string;
    }) => {
      if (data.invalidItemIds?.length) {
        for (const itemId of data.invalidItemIds) {
          removeFromCart(itemId);
        }
      }
      if (data.issues?.length) {
        setPreviewErrors(data.issues.map((issue) => issue.message));
      } else if (!data.error) {
        setPreviewErrors([]);
      }
      return data.valid === true;
    },
    [removeFromCart],
  );

  useEffect(() => {
    // Commandes en pause: rien a pre-valider, le panier ne partira pas.
    if (items.length === 0 || orderingPaused) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch('/api/orders/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: mapCartItemsForOrderApi(items),
            device_id: getDeviceId(),
          }),
          signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok) return;
        applyPreviewResult(data);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        logger.error('Cart preview error:', err);
      }
    }, 600);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [items, applyPreviewResult, orderingPaused]);

  // Tip amount computation
  const tipAmount = useMemo(() => {
    if (!tipsEnabled || tipPreset === 0) return 0;
    if (tipPreset === 'custom') {
      const parsed = parseFloat(customTipInput.replace(',', '.'));
      return Number.isFinite(parsed) && parsed > 0 ? roundForCurrency(parsed, currencyCode) : 0;
    }
    return tipPreset;
  }, [tipsEnabled, tipPreset, customTipInput, currencyCode]);

  // Smart suggestions (hook-owned)
  const { upsellItems, isLoadingUpsell } = useCartSuggestions(items, currentRestaurantId);

  // Handlers
  const handleAddUpsellItem = useCallback(
    (item: UpsellItem) => {
      if (!currentRestaurantId) return;
      // Upsell items are simple (no options), so their cart key is the id.
      const existingQty = items.find((l) => getCartItemKey(l) === item.id)?.quantity ?? 0;
      if (remainingItemCapacity(existingQty) <= 0) return;
      addToCart(
        {
          id: item.id,
          name: item.name,
          name_en: item.name_en,
          price: item.price,
          image_url: item.image_url,
          quantity: 1,
          category_name: item.category_name,
        },
        currentRestaurantId,
      );
    },
    [addToCart, currentRestaurantId, items],
  );

  const handleApplyPromo = useCallback(async () => {
    const code = promoInput.trim();
    if (!code) return;
    setPromoApplying(true);
    setPromoError(null);
    try {
      const result = await applyCoupon(code);
      if (result.success) {
        setPromoJustApplied(true);
        setPromoInput('');
        if (promoTimeoutRef.current) clearTimeout(promoTimeoutRef.current);
        promoTimeoutRef.current = setTimeout(() => setPromoJustApplied(false), 2500);
      } else {
        setPromoError(result.errorKey ? t(result.errorKey) : t('orderError'));
      }
    } catch (err) {
      logger.error('Promo apply error:', err);
      setPromoError(t('connectionError'));
    } finally {
      setPromoApplying(false);
    }
  }, [promoInput, applyCoupon, t]);

  // PC-02: the cart changed and the coupon no longer qualifies, tell the customer.
  useEffect(() => {
    if (!couponRevalidationError) return;
    setPromoError(t(couponRevalidationError));
    setPromoOpen(true);
  }, [couponRevalidationError, t]);

  const handleRemovePromo = useCallback(() => {
    removeCoupon();
    setPromoError(null);
    setPromoJustApplied(false);
  }, [removeCoupon]);

  const finalTotal = grandTotal + tipAmount;

  const handleSubmitOrder = async () => {
    if (submitLock.current || orderingPaused) return;
    submitLock.current = true;
    setIsSubmitting(true);
    setError(null);
    setOfferTakeaway(false);
    setPreviewErrors([]);

    try {
      const tableNumber = readScannedTable(tenantSlug) || undefined;
      const tableToken = tableNumber ? readScannedTableToken(tenantSlug) : null;
      // D5: sur place exige le jeton du QR de la table. Une table choisie a la
      // main (ou un QR imprime avant la signature) n'en a pas : rien ne part,
      // le convive scanne le QR ou choisit lui-meme d'emporter.
      if (tableNumber && !tableToken) {
        setError(t('tableQrNeeded'));
        setOfferTakeaway(true);
        return;
      }
      const orderItems = mapCartItemsForOrderApi(items);

      // Server-side pre-validation. Skipped when the browser is offline (or on a
      // transient network blip during the preview) so the order can still be
      // queued in the durable outbox; the same validation runs server-side when
      // the outbox drains the order on reconnect.
      const online = typeof navigator === 'undefined' || navigator.onLine;
      if (online) {
        try {
          const previewResponse = await fetch('/api/orders/preview', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: orderItems, device_id: getDeviceId() }),
          });
          const previewData = await previewResponse.json();
          // 429: la salle partage l'adresse du Wi-Fi, et les apercus des autres
          // clients peuvent avoir epuise la limite. L'apercu n'est qu'une aide:
          // la creation revalide tout et garde ses propres limites.
          if (!previewResponse.ok && previewResponse.status !== 429) {
            setError(serverMessage(previewData.error));
            if (previewData.details && Array.isArray(previewData.details)) {
              setPreviewErrors(previewData.details);
            }
            return;
          }
          if (previewResponse.ok && !applyPreviewResult(previewData)) {
            setError(t('cartStaleItems'));
            return;
          }
        } catch (previewErr) {
          // Transient network failure during preview: fall through so submitOrder
          // can queue the order durably instead of blocking it.
          logger.warn('Cart preview skipped (offline/transient)', { error: previewErr });
        }
      }

      const orderBody = {
        tableNumber,
        // C-009: sans table scannee, la commande part a emporter (le serveur
        // refuse un "sur place" sans vraie table).
        service_type: tableNumber ? 'dine_in' : 'takeaway',
        items: orderItems,
        notes: notes || undefined,
        display_currency: displayCurrency,
        tip_amount: tipAmount > 0 ? tipAmount : undefined,
        coupon_code: appliedCoupon?.code,
        // D5: jeton signe du QR de la table, exige pour manger sur place.
        table_token: tableToken || undefined,
      };
      const print = JSON.stringify(orderBody);
      if (clientRequestRef.current?.print !== print) {
        clientRequestRef.current = { id: crypto.randomUUID(), print };
      }
      const clientRequestId = clientRequestRef.current.id;

      // Route through the durable outbox: sent when online, queued in IndexedDB
      // when the network is unreachable / the server is transiently failing. The
      // client_request_id keeps replay idempotent server-side (migration
      // 20260628010000), so a queued-then-sent order never duplicates.
      const result = await submitOrder({
        endpoint: '/api/orders',
        clientRequestId,
        // D8: cle des limites de debit (pas l'IP partagee de la salle).
        body: { ...orderBody, device_id: getDeviceId() },
      });

      if (result.status === 'rejected') {
        // C-061 / D5: table inconnue, QR sans jeton, renouvele ou indisponible.
        // La table n'est PAS oubliee en silence : le convive lit pourquoi et
        // choisit d'emporter s'il le veut (bouton sous l'erreur).
        if (result.code === 'UNKNOWN_TABLE' || result.code?.startsWith('TABLE_')) {
          setOfferTakeaway(true);
        }
        // Server refused (validation/price/coupon): keep the cart. Nothing was
        // created; a corrected order gets its own idempotency key.
        if (result.details && Array.isArray(result.details)) {
          setPreviewErrors(result.details);
        }
        setError(serverMessage(result.error));
        return;
      }

      if (result.status === 'failed') {
        // Could neither send nor queue (no durable store): keep the cart.
        setError(t('connectionError'));
        return;
      }

      if (result.status === 'sent') {
        // Order created server-side. A corrupt/unavailable localStorage must NOT
        // block clearCart + redirect (else the user could re-submit a dup).
        const data = (result.data ?? {}) as { orderId?: string };
        rememberOrderId(tenantSlug, data.orderId);
      }

      // Retire the idempotency key on BOTH sent and queued: a queued order now
      // owns this key in the outbox, so the next cart must mint a fresh one -
      // otherwise a different order would dedupe against the queued one and be
      // silently dropped.
      const queuedRef = clientRequestId;
      clientRequestRef.current = null;
      clearCart();
      setTipPreset(0);
      setCustomTipInput('');

      if (result.status === 'sent') {
        const data = (result.data ?? {}) as { orderId?: string; awaitingValidation?: boolean };
        // D5: la page de confirmation dit qu'un serveur va valider la commande.
        router.push(
          href(
            `/order-confirmed?orderId=${data.orderId}${data.awaitingValidation ? '&validation=1' : ''}`,
          ),
        );
      } else {
        // Queued offline: confirm optimistically; the outbox will sync it.
        // After a timeout the server may already hold the order: say "checking".
        setQueuedOrder({ ref: queuedRef, checking: !!result.unconfirmed });
        // Meme adresse qu'avant, sans requete : un rechargement retombe dessus.
        window.history.replaceState(
          withDepth(null, parseDepth(window.history.state) ?? 0),
          '',
          href(`/order-confirmed?queued=1&ref=${queuedRef}${result.unconfirmed ? '&check=1' : ''}`),
        );
      }
    } catch (err) {
      logger.error('Order submission error:', err);
      setError(t('connectionError'));
    } finally {
      submitLock.current = false;
      setIsSubmitting(false);
    }
  };

  if (queuedOrder) {
    return <QueuedOrderScreen refId={queuedOrder.ref} checking={queuedOrder.checking} />;
  }

  // Empty cart state. Commandes en pause: l'ecran de pause prime, sinon un
  // panier vide inviterait a "ajouter quelques plats" qu'on ne peut pas commander.
  if (items.length === 0 && !orderingPaused) {
    return (
      <div className="h-full bg-white pb-20">
        <div className="max-w-lg mx-auto h-14 px-4 flex items-center">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => goBack(menuPath)}
            className="p-2 -ml-2 min-h-[44px] min-w-[44px] text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]"
            aria-label={t('ariaGoBack')}
          >
            <HugeiconsIcon icon={ArrowLeft01Icon} size={24} strokeWidth={1.5} className="w-6 h-6" />
          </Button>
        </div>

        <div className="flex flex-col items-center justify-center px-4 pt-20">
          <div className="w-32 h-32 bg-[var(--color-surface-alt)] rounded-full flex items-center justify-center mb-6">
            <HugeiconsIcon
              icon={ShoppingBag01Icon}
              size={64}
              strokeWidth={1.5}
              className="w-16 h-16 text-[var(--color-ink-soft)]"
            />
          </div>
          <h1 className="text-[20px] font-bold text-[var(--color-ink)] mb-2 text-center">
            {t('emptyCart')}
          </h1>
          <p className="text-[13px] text-[var(--color-ink-muted)] text-center mb-8 max-w-[280px]">
            {t('emptyCartDesc')}
          </p>
          <Button
            asChild
            className="h-[52px] px-8 rounded-full bg-[var(--color-ink)] text-white text-[15px] font-semibold hover:bg-black"
          >
            <Link href={menuPath} data-nav-dir="back">
              <HugeiconsIcon
                icon={ArrowLeft02Icon}
                size={16}
                strokeWidth={1.5}
                className="w-4 h-4"
              />
              {t('browseMenu')}
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  // Commandes en pause (fin d'essai, 7 jours de grace): le panier reste
  // stocke, mais rien ne peut partir. Le serveur refuse de toute facon.
  if (orderingPaused) {
    return (
      <div className="h-full bg-white pb-20">
        <div className="max-w-lg mx-auto h-14 px-4 flex items-center">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => goBack(menuPath)}
            className="p-2 -ml-2 min-h-[44px] min-w-[44px] text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]"
            aria-label={t('ariaGoBack')}
          >
            <HugeiconsIcon icon={ArrowLeft01Icon} size={24} strokeWidth={1.5} className="w-6 h-6" />
          </Button>
        </div>

        <div className="flex flex-col items-center justify-center px-4 pt-20">
          <div className="w-32 h-32 bg-[var(--color-surface-alt)] rounded-full flex items-center justify-center mb-6">
            <HugeiconsIcon
              icon={PauseCircleIcon}
              size={64}
              strokeWidth={1.5}
              className="w-16 h-16 text-[var(--color-ink-soft)]"
            />
          </div>
          <h1 className="text-[20px] font-bold text-[var(--color-ink)] mb-2 text-center">
            {t('orderingPaused')}
          </h1>
          <p className="text-[13px] text-[var(--color-ink-muted)] text-center mb-8 max-w-[280px]">
            {t('orderingPausedNotice')}
          </p>
          <Button
            asChild
            className="h-[52px] px-8 rounded-full bg-[var(--color-ink)] text-white text-[15px] font-semibold hover:bg-black"
          >
            <Link href={menuPath} data-nav-dir="back">
              <HugeiconsIcon
                icon={ArrowLeft02Icon}
                size={16}
                strokeWidth={1.5}
                className="w-4 h-4"
              />
              {t('browseMenu')}
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  // Main cart
  const notesLength = notes?.length ?? 0;

  return (
    <div
      className="min-h-full bg-[var(--color-surface-alt)]"
      style={{
        // Barre d'action (54px + 2x12px + filet) + marge: le Total reste lisible
        // au-dessus. La barre d'onglets est une soeur flex de main.
        paddingBottom: '112px',
      }}
    >
      {/* Cart header */}
      <AppNavBar
        title={t('cartTitle')}
        subtitle={
          tenant?.name || tableNum
            ? [tenant?.name, tableNum ? t('tableLabel', { num: tableNum }) : null]
                .filter(Boolean)
                .join(' - ')
            : undefined
        }
        fallbackHref={menuPath}
      />

      <div className="max-w-lg mx-auto px-4 pt-5 space-y-5">
        {/* C-009: sans table, la commande part a emporter. */}
        {!tableNum && tenantSlug && (
          <TakeawayLine tenantSlug={tenantSlug} tenantName={tenant?.name ?? ''} />
        )}

        {/* Errors */}
        {(error || validationErrors.length > 0) && (
          <div className="p-4 bg-[#FEF2F2] border border-[var(--color-divider)] rounded-xl">
            <div className="flex items-start gap-3">
              <HugeiconsIcon
                icon={AlertCircleIcon}
                size={20}
                strokeWidth={1.5}
                className="w-5 h-5 text-[var(--color-promo)] shrink-0 mt-0.5"
              />
              <div>
                {error && (
                  <p className="font-semibold text-[var(--color-promo)] text-[13px]">{error}</p>
                )}
                {offerTakeaway && tenantSlug && (
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-2 min-h-[44px]"
                    onClick={() => {
                      // Choix EXPLICITE du convive : la commande partira a emporter.
                      clearScannedTable(tenantSlug);
                      setOfferTakeaway(false);
                      setError(null);
                    }}
                  >
                    {t('orderTakeawayInstead')}
                  </Button>
                )}
                {validationErrors.length > 0 && (
                  <ul className="mt-1 text-[13px] text-[var(--color-promo)] list-disc list-inside">
                    {validationErrors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}

        {/* CART ITEMS */}
        <CartItemsList
          items={items}
          language={language}
          currencyCode={currencyCode}
          formatDisplayPrice={formatDisplayPrice}
          updateQuantity={updateQuantity}
          removeFromCart={removeFromCart}
          labels={{
            decrease: t('ariaDecrease'),
            increase: t('ariaIncrease'),
            remove: t('ariaRemoveItem'),
          }}
        />

        {/* KITCHEN NOTES */}
        {!notesOpen && !notes ? (
          <section>
            <Button
              variant="ghost"
              onClick={() => setNotesOpen(true)}
              aria-expanded={false}
              className="w-full justify-start gap-2 text-[14px] font-semibold text-[var(--color-ink)] py-3 hover:text-black"
            >
              <HugeiconsIcon icon={ChefHatIcon} size={16} strokeWidth={1.5} className="w-4 h-4" />
              <span>{t('cartNotesLabel')}</span>
              <HugeiconsIcon
                icon={ArrowRight01Icon}
                size={16}
                strokeWidth={1.5}
                className="w-4 h-4 ml-auto text-[var(--color-ink-soft)]"
              />
            </Button>
          </section>
        ) : (
          <section>
            <div className="flex items-center justify-between mb-2">
              <Label
                htmlFor="cart-notes"
                className="text-[13px] font-semibold text-[var(--color-ink)]"
              >
                {t('cartNotesLabel')}
              </Label>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => {
                  setNotesOpen(false);
                  setNotes('');
                  // Ensure the confirm CTA is never left hidden if the note is
                  // closed programmatically before a blur fires.
                  setNoteFocused(false);
                }}
                className="text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] h-11 w-11"
                aria-label={t('ariaClose')}
              >
                <HugeiconsIcon
                  icon={Cancel01Icon}
                  size={16}
                  strokeWidth={1.5}
                  className="w-4 h-4"
                />
              </Button>
            </div>
            <div className="relative">
              <Textarea
                id="cart-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value.slice(0, NOTES_MAX_LENGTH))}
                onFocus={() => setNoteFocused(true)}
                onBlur={() => setNoteFocused(false)}
                placeholder={t('cartNotesPlaceholder')}
                maxLength={NOTES_MAX_LENGTH}
                autoFocus
                className="w-full min-h-[80px] bg-[var(--color-surface-alt)] border border-[var(--color-divider)] rounded-xl px-3 py-3 text-[16px] md:text-[14px] font-normal text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus-visible:ring-0 focus-visible:border-[#D4D4D4] resize-none transition-colors"
              />
              <div className="mt-1 flex justify-end">
                <span className="text-[11px] text-[var(--color-ink-muted)]">
                  {notesLength}/{NOTES_MAX_LENGTH}
                </span>
              </div>
            </div>
          </section>
        )}

        {/* UPSELL SUGGESTIONS */}
        {items.length > 0 && (
          <UpsellSection
            upsellItems={upsellItems}
            isLoadingUpsell={isLoadingUpsell}
            menuPath={menuPath}
            language={language}
            currencyCode={currencyCode}
            resolveAndFormatPrice={resolveAndFormatPrice}
            onAdd={handleAddUpsellItem}
            labels={{
              title: t('upsellTitle'),
              subtitle: t('upsellSubtitle'),
              seeAll: t('seeAll'),
              ariaAdd: (name) => t('ariaAddUpsell', { name }),
            }}
          />
        )}

        {/* PROMO CODE: seulement si le restaurant accepte les codes promo. Un code
            deja applique reste visible pour pouvoir le retirer, sinon le panier
            serait refuse sans issue apres une coupure du reglage. */}
        {(tenant?.enable_coupons || appliedCoupon) && (
          <PromoSection
            appliedCoupon={appliedCoupon}
            confirmedDiscount={{
              amount: discountAmount,
              pending: couponPending,
            }}
            promoOpen={promoOpen}
            setPromoOpen={setPromoOpen}
            promoInput={promoInput}
            setPromoInput={setPromoInput}
            promoError={promoError}
            setPromoError={setPromoError}
            promoApplying={promoApplying}
            promoJustApplied={promoJustApplied}
            onApply={handleApplyPromo}
            onRemove={handleRemovePromo}
            currencyCode={currencyCode}
            formatDisplayPrice={formatDisplayPrice}
            labels={{
              promoCode: t('promoCode'),
              promoCodePlaceholder: t('promoCodePlaceholder'),
              apply: t('apply'),
              promoApplied: t('promoApplied'),
              ariaRemovePromo: t('ariaRemovePromo'),
              close: t('close'),
              promoPending: t('promoPending'),
            }}
          />
        )}

        {/* TIP SELECTOR */}
        {tipsEnabled && (
          <TipSection
            tipOpen={tipOpen}
            setTipOpen={setTipOpen}
            tipPreset={tipPreset}
            setTipPreset={setTipPreset}
            customTipInput={customTipInput}
            setCustomTipInput={setCustomTipInput}
            tipAmount={tipAmount}
            currencyCode={currencyCode}
            formatDisplayPrice={formatDisplayPrice}
            labels={{
              tip: t('tip'),
              tipNone: t('tipNone'),
              tipCustom: t('tipCustom'),
              tipCustomPlaceholder: t('tipCustomPlaceholder'),
              close: t('ariaClose'),
            }}
          />
        )}

        {/* ORDER SUMMARY */}
        <OrderSummary
          subtotal={subtotal}
          taxAmount={taxAmount}
          serviceChargeAmount={serviceChargeAmount}
          discountAmount={discountAmount}
          tipAmount={tipAmount}
          finalTotal={finalTotal}
          enableTax={enableTax}
          enableServiceCharge={enableServiceCharge}
          taxRate={taxRate}
          serviceChargeRate={serviceChargeRate}
          currencyCode={currencyCode}
          formatDisplayPrice={formatDisplayPrice}
          labels={{
            subtotal: t('subtotal'),
            tax: t('tax'),
            serviceCharge: t('serviceCharge'),
            discount: t('discount'),
            tip: t('tip'),
            total: t('total'),
            totalHint: t('totalHint'),
          }}
        />
      </div>

      {/* FLOATING CTA - hidden while the note field is focused (keyboard overlap) */}
      <div
        className={`fixed left-0 right-0 z-[60] border-t border-app-border bg-white px-4 py-3 ${
          noteFocused ? 'hidden' : ''
        }`}
        style={{ bottom: 'calc(var(--app-tabbar-h) + env(safe-area-inset-bottom, 0px))' }}
      >
        <div className="max-w-lg mx-auto">
          <Button
            onClick={handleSubmitOrder}
            disabled={isSubmitting || items.length === 0}
            className="w-full h-[54px] justify-between rounded-full bg-[var(--color-ink)] px-5 text-white font-semibold text-[15px] hover:bg-black shadow-[0_4px_16px_rgba(0,0,0,0.2)] disabled:opacity-100 disabled:bg-[var(--color-ink)]"
          >
            {isSubmitting ? (
              <HugeiconsIcon
                icon={Loading03Icon}
                size={24}
                strokeWidth={1.5}
                className="mx-auto w-6 h-6 animate-spin"
              />
            ) : (
              <>
                <span className="inline-flex min-w-0 items-center gap-2">
                  <HugeiconsIcon
                    icon={ChefHatIcon}
                    size={17}
                    strokeWidth={2}
                    className="h-[17px] w-[17px] shrink-0"
                  />
                  <span className="whitespace-nowrap">{t('confirmOrder')}</span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-2 tabular-nums">
                  {formatDisplayPrice(finalTotal, currencyCode)}
                  <HugeiconsIcon
                    icon={ArrowRight02Icon}
                    size={15}
                    strokeWidth={2.2}
                    className="h-[15px] w-[15px] shrink-0"
                  />
                </span>
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}

// Re-export for external callers that used to import from this file.
export { getCartItemKey };
