'use client';

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from 'react';
import { useTenant } from './TenantContext';
import { calculateOrderTotal } from '@/lib/pricing/tax';
import { logger } from '@/lib/logger';
import { MAX_ITEM_QTY } from '@/lib/utils/cart-display';
import { getDeviceId } from '@/lib/device-id';
// Remplace le localStorage du navigateur dans ce fichier : il ne leve jamais.
import { browserStorage as localStorage } from '@/lib/browser-storage';
import type {
  ServiceType,
  PricingBreakdown,
  CurrencyCode,
  MultiCurrencyPrices,
} from '@/types/admin.types';

// Définition des types
export type CartItem = {
  id: string;
  name: string;
  price: number;
  prices?: MultiCurrencyPrices;
  quantity: number;
  image_url?: string;
  restaurant_id?: string;
  name_en?: string;
  selectedOption?: { name_fr: string; name_en?: string };
  selectedVariant?: {
    // Stable DB id; lets the server verify the price by id (audit H4).
    id?: string;
    name_fr: string;
    name_en?: string;
    price: number;
    prices?: MultiCurrencyPrices;
  };
  category_id?: string;
  category_name?: string;
  // --- Phase 3: modifiers, notes, course ----------------
  modifiers?: { id?: string; name: string; price: number; prices?: MultiCurrencyPrices }[];
  customerNotes?: string;
  course?: string;
};

export type AppliedCoupon = {
  code: string;
  discountAmount: number;
  couponId: string;
  /** Subtotal the discount was computed on; a different cart re-checks it (PC-02). */
  validatedSubtotal?: number;
} | null;

type CartContextType = {
  items: CartItem[];
  addToCart: (item: CartItem, restaurantId: string, skipConfirm?: boolean) => void;
  removeFromCart: (id: string) => void;
  updateQuantity: (id: string, quantity: number) => void;
  clearCart: () => void;
  totalItems: number;
  totalPrice: number; // backward compat = subtotal
  currentRestaurantId: string | null;
  restaurantId: string | null;
  lastVisitedMenuUrl: string | null;
  setLastVisitedMenuUrl: (url: string) => void;
  pendingAddToCart: { item: CartItem; restaurantId: string } | null;
  confirmPendingAddToCart: () => void;
  cancelPendingAddToCart: () => void;
  notes: string;
  setNotes: (notes: string) => void;
  canAddToCart: (restaurantId: string) => boolean;
  // --- Phase 3: new state & methods --------------------
  appliedCoupon: AppliedCoupon;
  /** i18n key set when a coupon was dropped because the changed cart no longer qualifies. */
  couponRevalidationError: string | null;
  /** A coupon is applied but the server has not confirmed it for the current cart. */
  couponPending: boolean;
  serviceType: ServiceType;
  roomNumber: string;
  deliveryAddress: string;
  subtotal: number;
  taxAmount: number;
  serviceChargeAmount: number;
  discountAmount: number;
  grandTotal: number;
  currencyCode: CurrencyCode;
  enableTax: boolean;
  enableServiceCharge: boolean;
  taxRate: number;
  serviceChargeRate: number;
  applyCoupon: (code: string) => Promise<{ success: boolean; errorKey?: string }>;
  removeCoupon: () => void;
  setServiceType: (type: ServiceType) => void;
  setRoomNumber: (num: string) => void;
  setDeliveryAddress: (addr: string) => void;
};

// Split into data + actions to prevent unnecessary re-renders.
// Components that only dispatch actions (addToCart, removeFromCart...)
// don't re-render when cart items change.
type CartDataContextType = Pick<
  CartContextType,
  | 'items'
  | 'totalItems'
  | 'totalPrice'
  | 'currentRestaurantId'
  | 'restaurantId'
  | 'lastVisitedMenuUrl'
  | 'pendingAddToCart'
  | 'notes'
  | 'appliedCoupon'
  | 'couponRevalidationError'
  | 'couponPending'
  | 'serviceType'
  | 'roomNumber'
  | 'deliveryAddress'
  | 'subtotal'
  | 'taxAmount'
  | 'serviceChargeAmount'
  | 'discountAmount'
  | 'grandTotal'
  | 'currencyCode'
  | 'enableTax'
  | 'enableServiceCharge'
  | 'taxRate'
  | 'serviceChargeRate'
>;

type CartActionsContextType = Pick<
  CartContextType,
  | 'addToCart'
  | 'removeFromCart'
  | 'updateQuantity'
  | 'clearCart'
  | 'setLastVisitedMenuUrl'
  | 'confirmPendingAddToCart'
  | 'cancelPendingAddToCart'
  | 'setNotes'
  | 'canAddToCart'
  | 'applyCoupon'
  | 'removeCoupon'
  | 'setServiceType'
  | 'setRoomNumber'
  | 'setDeliveryAddress'
>;

const CartDataContext = createContext<CartDataContextType | undefined>(undefined);
const CartActionsContext = createContext<CartActionsContextType | undefined>(undefined);
// Legacy combined context for backward compatibility
const CartContext = createContext<CartContextType | undefined>(undefined);

// Génère une clé unique pour identifier un item du panier (inclut option/variante/modifiers)
const getCartItemKey = (item: CartItem): string => {
  let key = item.id;
  if (item.selectedOption) {
    key += `-opt-${item.selectedOption.name_fr}`;
  }
  if (item.selectedVariant) {
    key += `-var-${item.selectedVariant.id ?? item.selectedVariant.name_fr}`;
  }
  if (item.modifiers && item.modifiers.length > 0) {
    const modKey = item.modifiers
      .map((m) => m.id ?? m.name)
      .sort()
      .join(',');
    key += `-mod-${modKey}`;
  }
  return key;
};

interface CartProviderProps {
  children: React.ReactNode;
}

export const CartProvider = ({ children }: CartProviderProps) => {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { tenantId: _tenantId, slug: tenantSlug, tenant } = useTenant();

  const [items, setItems] = useState<CartItem[]>([]);
  const [currentRestaurantId, setCurrentRestaurantId] = useState<string | null>(null);
  const [lastVisitedMenuUrl, setLastVisitedMenuUrlState] = useState<string | null>(null);
  const [pendingAddToCart, setPendingAddToCart] = useState<{
    item: CartItem;
    restaurantId: string;
  } | null>(null);
  const [notes, setNotes] = useState<string>('');
  const [isHydrated, setIsHydrated] = useState(false);

  // --- Phase 3: new state ---------------------------------
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon>(null);
  const [couponRevalidationError, setCouponRevalidationError] = useState<string | null>(null);
  // Bumped to try again after a "no verdict" (429, 5xx, network, timeout); its
  // value drives the backoff, so it goes back to 0 with every new verdict or code.
  const [couponRetry, setCouponRetry] = useState(0);
  const [serviceType, setServiceTypeState] = useState<ServiceType>('dine_in');
  const [roomNumber, setRoomNumberState] = useState<string>('');
  const [deliveryAddress, setDeliveryAddressState] = useState<string>('');

  // Tenant config for pricing (from TenantContext)
  const currencyCode: CurrencyCode = (tenant?.currency as CurrencyCode) || 'XAF';
  const enableTax = tenant?.enable_tax ?? false;
  const enableServiceCharge = tenant?.enable_service_charge ?? false;
  const taxRate = tenant?.tax_rate ?? 0;
  const serviceChargeRate = tenant?.service_charge_rate ?? 0;

  // Clés localStorage avec namespace tenant
  const getStorageKey = useCallback(
    (key: string) => {
      return tenantSlug ? `attabl_${tenantSlug}_${key}` : `attabl_${key}`;
    },
    [tenantSlug],
  );

  // Chargement initial depuis localStorage
  useEffect(() => {
    const savedCart = localStorage.getItem(getStorageKey('cart'));
    const savedResto = localStorage.getItem(getStorageKey('cart_restaurant_id'));
    const savedLastMenu = localStorage.getItem(getStorageKey('last_menu'));
    const savedNotes = localStorage.getItem(getStorageKey('cart_notes'));
    const savedCoupon = localStorage.getItem(getStorageKey('cart_coupon'));
    const savedServiceType = localStorage.getItem(getStorageKey('cart_service_type'));
    const savedRoomNumber = localStorage.getItem(getStorageKey('cart_room_number'));
    const savedDeliveryAddress = localStorage.getItem(getStorageKey('cart_delivery_address'));

    if (savedCart) {
      try {
        setItems(JSON.parse(savedCart));
      } catch (e) {
        logger.error('Error parsing cart from localStorage', e);
      }
    }
    if (savedResto) setCurrentRestaurantId(savedResto);
    if (savedLastMenu) setLastVisitedMenuUrlState(savedLastMenu);
    if (savedNotes) setNotes(savedNotes);
    if (savedCoupon) {
      try {
        setAppliedCoupon(JSON.parse(savedCoupon));
      } catch (e) {
        logger.error('Error parsing coupon from localStorage', e);
      }
    }
    if (savedServiceType) setServiceTypeState(savedServiceType as ServiceType);
    if (savedRoomNumber) setRoomNumberState(savedRoomNumber);
    if (savedDeliveryAddress) setDeliveryAddressState(savedDeliveryAddress);

    setIsHydrated(true);
  }, [getStorageKey]);

  // Sauvegarde automatique
  useEffect(() => {
    if (!isHydrated) return;

    localStorage.setItem(getStorageKey('cart'), JSON.stringify(items));

    if (currentRestaurantId) {
      localStorage.setItem(getStorageKey('cart_restaurant_id'), currentRestaurantId);
    } else {
      localStorage.removeItem(getStorageKey('cart_restaurant_id'));
    }

    if (lastVisitedMenuUrl) {
      localStorage.setItem(getStorageKey('last_menu'), lastVisitedMenuUrl);
    } else {
      localStorage.removeItem(getStorageKey('last_menu'));
    }

    localStorage.setItem(getStorageKey('cart_notes'), notes);

    // Phase 3: persist new state
    if (appliedCoupon) {
      localStorage.setItem(getStorageKey('cart_coupon'), JSON.stringify(appliedCoupon));
    } else {
      localStorage.removeItem(getStorageKey('cart_coupon'));
    }
    localStorage.setItem(getStorageKey('cart_service_type'), serviceType);
    if (roomNumber) {
      localStorage.setItem(getStorageKey('cart_room_number'), roomNumber);
    } else {
      localStorage.removeItem(getStorageKey('cart_room_number'));
    }
    if (deliveryAddress) {
      localStorage.setItem(getStorageKey('cart_delivery_address'), deliveryAddress);
    } else {
      localStorage.removeItem(getStorageKey('cart_delivery_address'));
    }
  }, [
    items,
    currentRestaurantId,
    lastVisitedMenuUrl,
    notes,
    appliedCoupon,
    serviceType,
    roomNumber,
    deliveryAddress,
    isHydrated,
    getStorageKey,
  ]);

  // SaaS V1 : 1 panier = 1 restaurant uniquement (pas de cross-venue)
  const canAddToCart = useCallback(
    (newRestaurantId: string): boolean => {
      if (items.length === 0) return true;
      return currentRestaurantId === newRestaurantId;
    },
    [items.length, currentRestaurantId],
  );

  const addToCart = useCallback(
    (newItem: CartItem, restaurantId: string, skipConfirm: boolean = false) => {
      // Si panier non vide et restaurant différent
      if (!canAddToCart(restaurantId) && !skipConfirm) {
        // Demander confirmation avant de vider le panier
        setPendingAddToCart({ item: newItem, restaurantId });
        return;
      }

      const shouldClearCart = !canAddToCart(restaurantId) && skipConfirm;

      if (items.length === 0 || shouldClearCart) {
        setCurrentRestaurantId(restaurantId);
      }

      // La quantite choisie par l'appelant (fenetre d'options: 2, 3...) est
      // conservee. Les appelants unitaires passent quantity: 1.
      const addedQty = Math.min(MAX_ITEM_QTY, Math.max(1, Math.floor(newItem.quantity || 1)));

      setItems((prevItems) => {
        // Si on doit vider le panier (changement de restaurant confirmé)
        if (shouldClearCart) {
          return [{ ...newItem, quantity: addedQty, restaurant_id: restaurantId }];
        }

        // Vérifier si l'item existe déjà (avec même option/variante/modifiers)
        const cartItemKey = getCartItemKey(newItem);
        const existingItem = prevItems.find((i) => getCartItemKey(i) === cartItemKey);

        if (existingItem) {
          return prevItems.map((i) =>
            getCartItemKey(i) === cartItemKey
              ? { ...i, quantity: Math.min(MAX_ITEM_QTY, i.quantity + addedQty) }
              : i,
          );
        }

        return [...prevItems, { ...newItem, quantity: addedQty, restaurant_id: restaurantId }];
      });
    },
    [canAddToCart, items.length],
  );

  const confirmPendingAddToCart = useCallback(() => {
    if (pendingAddToCart) {
      addToCart(pendingAddToCart.item, pendingAddToCart.restaurantId, true);
      setPendingAddToCart(null);
    }
  }, [pendingAddToCart, addToCart]);

  const cancelPendingAddToCart = useCallback(() => {
    setPendingAddToCart(null);
  }, []);

  // `id` may be a full cart-item key (per-line ops from the UI) OR a bare menu
  // item id (server invalidation via order preview). When it matches a line key
  // exactly, target ONLY that line - otherwise a plain item ("x") and its
  // modified sibling ("x-<hash>") collide, because the sibling's base id also
  // equals "x". Fall back to the bare-id match only when no key matches.
  const removeFromCart = useCallback((id: string) => {
    setItems((prev) => {
      const keyMatch = prev.some((i) => getCartItemKey(i) === id);
      const newItems = prev.filter((i) => (keyMatch ? getCartItemKey(i) !== id : i.id !== id));
      if (newItems.length === 0) {
        setCurrentRestaurantId(null);
      }
      return newItems;
    });
  }, []);

  const updateQuantity = useCallback(
    (id: string, quantity: number) => {
      if (quantity < 1) {
        removeFromCart(id);
        return;
      }
      setItems((prev) => {
        const keyMatch = prev.some((i) => getCartItemKey(i) === id);
        return prev.map((i) =>
          (keyMatch ? getCartItemKey(i) === id : i.id === id) ? { ...i, quantity } : i,
        );
      });
    },
    [removeFromCart],
  );

  // Bumped on every customer change of coupon, read by the revalidation (PC-02).
  const couponGeneration = useRef(0);

  const clearCart = useCallback(() => {
    setItems([]);
    setCurrentRestaurantId(null);
    setNotes('');
    couponGeneration.current += 1;
    setAppliedCoupon(null);
    setCouponRevalidationError(null);
    setCouponRetry(0);
    setServiceTypeState('dine_in');
    setRoomNumberState('');
    setDeliveryAddressState('');
    localStorage.removeItem(getStorageKey('cart'));
    localStorage.removeItem(getStorageKey('cart_restaurant_id'));
    localStorage.removeItem(getStorageKey('cart_notes'));
    localStorage.removeItem(getStorageKey('cart_coupon'));
    localStorage.removeItem(getStorageKey('cart_service_type'));
    localStorage.removeItem(getStorageKey('cart_room_number'));
    localStorage.removeItem(getStorageKey('cart_delivery_address'));
  }, [getStorageKey]);

  const setLastVisitedMenuUrl = useCallback((url: string) => {
    setLastVisitedMenuUrlState(url);
  }, []);

  // --- Phase 3: new methods --------------------------------

  const setServiceType = useCallback((type: ServiceType) => {
    setServiceTypeState(type);
    // Clear room/address when switching away
    if (type !== 'room_service') setRoomNumberState('');
    if (type !== 'delivery') setDeliveryAddressState('');
  }, []);

  const setRoomNumber = useCallback((num: string) => {
    setRoomNumberState(num);
  }, []);

  const setDeliveryAddress = useCallback((addr: string) => {
    setDeliveryAddressState(addr);
  }, []);

  // Client-side coupon is optimistic - server re-validates tenant ownership
  // and usage limits during order creation (see /api/orders/route.ts).
  const applyCoupon = useCallback(
    async (code: string): Promise<{ success: boolean; errorKey?: string }> => {
      try {
        const couponSubtotal = items.reduce((acc, item) => {
          const modifiersTotal = item.modifiers?.reduce((s, m) => s + m.price, 0) || 0;
          return acc + (item.price + modifiersTotal) * item.quantity;
        }, 0);
        const response = await fetch('/api/coupons/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code,
            subtotal: couponSubtotal,
            // D8 (audit 2026-12-03): cle des limites de debit a la place de l'IP.
            device_id: getDeviceId(),
          }),
        });

        // 429 is "too many tries", not a verdict on the code.
        if (response.status === 429) return { success: false, errorKey: 'promoTooMany' };

        const data = await response.json();

        if (!response.ok || !data.valid) {
          // Return an i18n key, not a raw string, so the UI stays localized
          // (the previous hardcoded French leaked to English users).
          return { success: false, errorKey: 'promoInvalid' };
        }

        couponGeneration.current += 1;
        setAppliedCoupon({
          code: code.toUpperCase().trim(),
          discountAmount: data.discountAmount,
          couponId: data.couponId,
          validatedSubtotal: couponSubtotal,
        });
        setCouponRevalidationError(null);
        setCouponRetry(0);

        return { success: true };
      } catch {
        return { success: false, errorKey: 'connectionError' };
      }
    },
    [items],
  );

  const removeCoupon = useCallback(() => {
    couponGeneration.current += 1;
    setAppliedCoupon(null);
    setCouponRevalidationError(null);
    setCouponRetry(0);
  }, []);

  // --- Derived pricing calculations ------------------------
  const totalItems = items.reduce((acc, item) => acc + item.quantity, 0);

  // Subtotal: sum of (item price + modifiers) * quantity
  const subtotal = useMemo(() => {
    return items.reduce((acc, item) => {
      const modifiersTotal = item.modifiers?.reduce((s, m) => s + m.price, 0) || 0;
      return acc + (item.price + modifiersTotal) * item.quantity;
    }, 0);
  }, [items]);

  // PC-02: the discount was computed on the cart as it was (a percentage, a
  // minimum order or a cap depend on the subtotal). Re-check it server-side once
  // the cart settles, as the POS does (usePosCoupon), instead of showing a stale
  // amount that the order would not honour.
  const couponCode = appliedCoupon?.code;
  const couponValidatedSubtotal = appliedCoupon?.validatedSubtotal;
  useEffect(() => {
    // An empty cart is left to the existing flow (clearCart drops the coupon).
    if (!isHydrated || !couponCode || subtotal <= 0 || couponValidatedSubtotal === subtotal) return;
    let stale = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const retryLater = () => {
      // 15 s, 30 s, 60 s, then every 120 s: a shared wifi behind one IP must
      // not keep the rate limit saturated (L-5).
      const delay = Math.min(15000 * 2 ** couponRetry, 120000);
      if (!stale) retryTimer = setTimeout(() => setCouponRetry((n) => n + 1), delay);
    };
    const timer = setTimeout(async () => {
      // A verdict on the coupon as it was: ignored if the customer applied,
      // removed or cleared a coupon meanwhile (the effect cleanup runs too late).
      const generation = couponGeneration.current;
      try {
        const response = await fetch('/api/coupons/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: couponCode, subtotal, device_id: getDeviceId() }),
          signal: AbortSignal.timeout(10000),
        });
        // 429 and 5xx are "no verdict" (rate limit, outage), not a rejection.
        if (response.status === 429 || response.status >= 500) {
          retryLater();
          return;
        }
        const data = await response.json();
        if (stale || generation !== couponGeneration.current) return;
        if (!response.ok || !data.valid) {
          setAppliedCoupon(null);
          setCouponRevalidationError('promoInvalid');
          setCouponRetry(0);
          return;
        }
        setAppliedCoupon((prev) =>
          prev
            ? { ...prev, discountAmount: data.discountAmount, validatedSubtotal: subtotal }
            : prev,
        );
        setCouponRetry(0);
      } catch {
        // Network error or timeout = no verdict: keep the coupon, but its
        // discount is not shown until the server confirms it for this cart.
        retryLater();
      }
    }, 400);
    return () => {
      stale = true;
      clearTimeout(timer);
      clearTimeout(retryTimer);
    };
  }, [isHydrated, couponCode, couponValidatedSubtotal, subtotal, couponRetry]);

  // Full pricing breakdown using calculateOrderTotal

  // Only a discount the server validated for THIS subtotal counts: never the
  // amount of an older cart while a revalidation is pending or has failed.
  const couponPending = !!appliedCoupon && appliedCoupon.validatedSubtotal !== subtotal;
  const pricing: PricingBreakdown = useMemo(() => {
    const discount = appliedCoupon && !couponPending ? appliedCoupon.discountAmount : 0;
    return calculateOrderTotal(
      subtotal,
      {
        enable_tax: enableTax,
        tax_rate: taxRate,
        enable_service_charge: enableServiceCharge,
        service_charge_rate: serviceChargeRate,
      },
      discount,
      // Round the preview to the tenant's currency so it matches the server
      // (audit H1: EUR/USD need 2 decimals, XAF/XOF 0).
      currencyCode,
    );
  }, [
    subtotal,
    enableTax,
    taxRate,
    enableServiceCharge,
    serviceChargeRate,
    appliedCoupon,
    couponPending,
    currencyCode,
  ]);

  // Backward compat: totalPrice = subtotal
  const totalPrice = subtotal;

  // Memoize data and actions separately to prevent unnecessary re-renders
  const dataValue: CartDataContextType = useMemo(
    () => ({
      items,
      totalItems,
      totalPrice,
      currentRestaurantId,
      restaurantId: currentRestaurantId,
      lastVisitedMenuUrl,
      pendingAddToCart,
      notes,
      appliedCoupon,
      couponRevalidationError,
      couponPending,
      serviceType,
      roomNumber,
      deliveryAddress,
      subtotal: pricing.subtotal,
      taxAmount: pricing.taxAmount,
      serviceChargeAmount: pricing.serviceChargeAmount,
      discountAmount: pricing.discountAmount,
      grandTotal: pricing.total,
      currencyCode,
      enableTax,
      enableServiceCharge,
      taxRate,
      serviceChargeRate,
    }),
    [
      items,
      totalItems,
      totalPrice,
      currentRestaurantId,
      lastVisitedMenuUrl,
      pendingAddToCart,
      notes,
      appliedCoupon,
      couponRevalidationError,
      couponPending,
      serviceType,
      roomNumber,
      deliveryAddress,
      pricing,
      currencyCode,
      enableTax,
      enableServiceCharge,
      taxRate,
      serviceChargeRate,
    ],
  );

  const actionsValue: CartActionsContextType = useMemo(
    () => ({
      addToCart,
      removeFromCart,
      updateQuantity,
      clearCart,
      setLastVisitedMenuUrl,
      confirmPendingAddToCart,
      cancelPendingAddToCart,
      setNotes,
      canAddToCart,
      applyCoupon,
      removeCoupon,
      setServiceType,
      setRoomNumber,
      setDeliveryAddress,
    }),
    [
      addToCart,
      removeFromCart,
      updateQuantity,
      clearCart,
      setLastVisitedMenuUrl,
      confirmPendingAddToCart,
      cancelPendingAddToCart,
      canAddToCart,
      applyCoupon,
      removeCoupon,
      setServiceType,
      setRoomNumber,
      setDeliveryAddress,
    ],
  );

  // Combined value for backward compat
  const combinedValue: CartContextType = useMemo(
    () => ({ ...dataValue, ...actionsValue }),
    [dataValue, actionsValue],
  );

  return (
    <CartActionsContext.Provider value={actionsValue}>
      <CartDataContext.Provider value={dataValue}>
        <CartContext.Provider value={combinedValue}>{children}</CartContext.Provider>
      </CartDataContext.Provider>
    </CartActionsContext.Provider>
  );
};

/** Full cart context (data + actions). Use when you need both. */
export const useCart = () => {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
};

/** Cart data only - re-renders when items/pricing change. */
export const useCartData = () => {
  const context = useContext(CartDataContext);
  if (!context) {
    throw new Error('useCartData must be used within a CartProvider');
  }
  return context;
};

/** Cart actions only - stable refs, never causes re-renders. */
export const useCartActions = () => {
  const context = useContext(CartActionsContext);
  if (!context) {
    throw new Error('useCartActions must be used within a CartProvider');
  }
  return context;
};
