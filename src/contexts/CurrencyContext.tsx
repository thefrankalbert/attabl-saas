'use client';

import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
  type ReactNode,
} from 'react';
// Remplace le localStorage du navigateur dans ce fichier : il ne leve jamais.
import { browserStorage as localStorage } from '@/lib/browser-storage';

// --- Types ----------------------------------------------

export type DisplayCurrency = 'XAF' | 'XOF' | 'EUR' | 'USD';

interface CurrencyContextValue {
  /** The user's chosen display currency */
  displayCurrency: DisplayCurrency;
  /** Update the display currency (persisted to localStorage) */
  setDisplayCurrency: (code: DisplayCurrency) => void;
  /**
   * Format a price for display, converting from `baseCurrency` to the
   * user's display currency.
   * @param amount   - price in the base (tenant) currency
   * @param baseCurrency - the tenant's native currency (default: XAF)
   */
  formatDisplayPrice: (amount: number, baseCurrency?: string) => string;
  /**
   * Resolve the correct price (manual or auto-converted) and format it.
   * 1. If displayCurrency === baseCurrency → return basePrice directly
   * 2. If manualPrices[displayCurrency] exists → use exact manual price
   * 3. Else → auto-convert (fallback)
   */
  resolveAndFormatPrice: (
    basePrice: number,
    manualPrices?: Record<string, number> | null,
    baseCurrency?: string,
  ) => string;
  /** Currencies the tenant supports for display */
  supportedCurrencies: DisplayCurrency[];
}

// --- Constants ------------------------------------------

const STORAGE_KEY = 'attabl_display_currency';

/**
 * Conversion rates TO XAF.
 *
 * - EUR: Fixed peg (CFA franc pegged to Euro via BCEAO: 1 EUR = 655.957 XAF).
 *   This rate is permanent and guaranteed by treaty - no update needed.
 *
 * - USD: fetched on mount from our own /api/exchange-rate route (the server calls
 *   the rate service, so the visitor's IP never reaches a third party).
 *   Falls back to 605 if the route is unreachable.
 */
const DEFAULT_RATES_TO_XAF: Record<string, number> = {
  XAF: 1,
  // XOF (BCEAO franc CFA) and XAF (BEAC franc CFA) are both pegged 1:1 to each
  // other via their shared peg to the euro (655.957). Treat them as equivalent
  // for conversion purposes - they share the same user-facing "FCFA" label.
  XOF: 1,
  EUR: 655.957,
  USD: 605,
};

// --- Helpers --------------------------------------------

function readStored(fallback: string): DisplayCurrency {
  if (typeof window === 'undefined') return fallback as DisplayCurrency;
  const stored = localStorage.getItem(STORAGE_KEY) as DisplayCurrency | null;
  // Normalize: XAF and XOF are both "FCFA" - treat legacy XAF stored values
  // as XOF so the currency selector shows the correct active state.
  if (stored === 'XAF') return 'XOF' as DisplayCurrency;
  return stored || (fallback as DisplayCurrency);
}

function convert(amount: number, from: string, to: string, rates: Record<string, number>): number {
  if (from === to) return amount;
  const fromRate = rates[from] ?? 1;
  const toRate = rates[to] ?? 1;
  // from -> XAF -> to
  return (amount * fromRate) / toRate;
}

/** Format number with visible thin-space (U+2009) thousands separator */
function formatWithThinSpace(n: number, decimals = 0): string {
  const [int, dec] = n.toFixed(decimals).split('.');
  const withSep = int.replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009');
  return dec !== undefined ? `${withSep},${dec}` : withSep;
}

function formatConverted(amount: number, currency: DisplayCurrency): string {
  switch (currency) {
    case 'XAF':
    case 'XOF':
      // Both ISO codes (XAF = BEAC / central Africa, XOF = BCEAO / west Africa)
      // are known by users as "FCFA" (franc CFA). Display the common name.
      return `${formatWithThinSpace(Math.round(amount))} FCFA`;
    case 'EUR':
      return `${formatWithThinSpace(amount, 2)} EUR`;
    case 'USD':
      return `${formatWithThinSpace(amount, 2)} USD`;
    default:
      return `${formatWithThinSpace(Math.round(amount))} FCFA`;
  }
}

// --- Context --------------------------------------------

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

export function CurrencyProvider({
  children,
  tenantCurrency = 'XAF',
  supportedCurrencies: supportedCurrenciesProp,
}: {
  children: ReactNode;
  tenantCurrency?: string;
  supportedCurrencies?: string[];
}) {
  const supportedCurrencies = (supportedCurrenciesProp || [tenantCurrency]) as DisplayCurrency[];

  // Start from the tenant currency (stable server/client value) and adopt the
  // stored preference after mount. Reading localStorage in the initializer
  // would cause a hydration mismatch (rule 03-responsive).
  const [displayCurrency, setDisplayCurrencyState] = useState<DisplayCurrency>(
    tenantCurrency as DisplayCurrency,
  );

  useEffect(() => {
    const stored = readStored(tenantCurrency);
    // Only adopt the stored preference if this tenant actually supports it. The
    // localStorage key is shared across tenants, so a customer who picked EUR on a
    // multi-currency (Pro+) restaurant must NOT keep EUR on a plan that only offers
    // its own currency - the order route would reject the alternate currency.
    if (stored !== tenantCurrency && supportedCurrencies.includes(stored)) {
      setDisplayCurrencyState(stored);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, []);

  const [ratesToXaf, setRatesToXaf] = useState<Record<string, number>>(DEFAULT_RATES_TO_XAF);
  const hasFetched = useRef(false);

  useEffect(() => {
    if (hasFetched.current) return;
    hasFetched.current = true;
    fetch('/api/exchange-rate')
      .then((res) => (res.ok ? (res.json() as Promise<{ rate?: number }>) : null))
      .then((json) => {
        const rate = json?.rate;
        if (typeof rate === 'number' && rate > 0) {
          setRatesToXaf((prev) => ({ ...prev, USD: rate }));
        }
      })
      .catch(() => {
        // Valeur de repli deja en place (DEFAULT_RATES_TO_XAF.USD).
      });
  }, []);

  const setDisplayCurrency = useCallback((code: DisplayCurrency) => {
    setDisplayCurrencyState(code);
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, code);
    }
  }, []);

  const formatDisplayPrice = useCallback(
    (amount: number, baseCurrency?: string) => {
      const base = baseCurrency || tenantCurrency;
      const converted = convert(amount, base, displayCurrency, ratesToXaf);
      return formatConverted(converted, displayCurrency);
    },
    [displayCurrency, tenantCurrency, ratesToXaf],
  );

  const resolveAndFormatPrice = useCallback(
    (
      basePrice: number,
      manualPrices?: Record<string, number> | null,
      baseCurrency?: string,
    ): string => {
      const base = baseCurrency || tenantCurrency;

      // 1. Same currency - no conversion needed
      if (displayCurrency === base) {
        return formatConverted(basePrice, displayCurrency);
      }

      // 2. Manual price exists - use it directly
      if (
        manualPrices &&
        manualPrices[displayCurrency] != null &&
        manualPrices[displayCurrency]! > 0
      ) {
        return formatConverted(manualPrices[displayCurrency]!, displayCurrency);
      }

      // 3. Fallback - auto-convert
      const converted = convert(basePrice, base, displayCurrency, ratesToXaf);
      return formatConverted(converted, displayCurrency);
    },
    [displayCurrency, tenantCurrency, ratesToXaf],
  );

  return (
    <CurrencyContext.Provider
      value={{
        displayCurrency,
        setDisplayCurrency,
        formatDisplayPrice,
        resolveAndFormatPrice,
        supportedCurrencies,
      }}
    >
      {children}
    </CurrencyContext.Provider>
  );
}

export function useDisplayCurrency() {
  const ctx = useContext(CurrencyContext);
  if (!ctx) {
    // Fallback for components outside the provider (e.g., tests)
    return {
      displayCurrency: 'XAF' as DisplayCurrency,
      setDisplayCurrency: () => {},
      formatDisplayPrice: (amount: number) => `${Math.round(amount).toLocaleString('fr-FR')} FCFA`,
      resolveAndFormatPrice: (amount: number) =>
        `${Math.round(amount).toLocaleString('fr-FR')} FCFA`,
      supportedCurrencies: ['XAF'] as DisplayCurrency[],
    };
  }
  return ctx;
}
