/**
 * Multi-Currency Formatting Utilities
 *
 * Supports XAF (FCFA), EUR (€), USD ($)
 * Use formatCurrency() everywhere instead of hardcoded "FCFA"
 */

import { CURRENCIES, type CurrencyCode, DEFAULT_CURRENCY_CODE } from '@/lib/constants';

export type CurrencyConfig = (typeof CURRENCIES)[CurrencyCode];

/**
 * Get the configuration for a given currency code
 */
export function getCurrencyConfig(code?: CurrencyCode | string | null): CurrencyConfig {
  if (code && code in CURRENCIES) {
    return CURRENCIES[code as CurrencyCode];
  }
  return CURRENCIES[DEFAULT_CURRENCY_CODE];
}

/**
 * Format an amount with the correct currency symbol and locale
 *
 * @example
 * formatCurrency(1000)           // "1 000 FCFA"
 * formatCurrency(1000, 'XAF')    // "1 000 FCFA"
 * formatCurrency(12.5, 'EUR')    // "12,50 €"
 * formatCurrency(12.5, 'USD')    // "$12.50"
 */
export function formatCurrency(
  amount: number,
  currencyCode?: CurrencyCode | string | null,
): string {
  const config = getCurrencyConfig(currencyCode);

  const formatted = new Intl.NumberFormat(config.locale, {
    minimumFractionDigits: config.decimals,
    maximumFractionDigits: config.decimals,
  }).format(amount);

  if (config.position === 'before') {
    return `${config.symbol}${formatted}`;
  }
  return `${formatted} ${config.symbol}`;
}

/**
 * Format an amount WITHOUT the currency symbol (for printed receipts)
 *
 * @example
 * formatAmount(1000, 'XAF')    // "1 000"
 * formatAmount(12.5, 'EUR')    // "12,50"
 * formatAmount(12.5, 'USD')    // "12.50"
 */
export function formatAmount(amount: number, currencyCode?: CurrencyCode | string | null): string {
  const config = getCurrencyConfig(currencyCode);

  return new Intl.NumberFormat(config.locale, {
    minimumFractionDigits: config.decimals,
    maximumFractionDigits: config.decimals,
  }).format(amount);
}

/**
 * Get just the currency symbol
 */
export function getCurrencySymbol(currencyCode?: CurrencyCode | string | null): string {
  return getCurrencyConfig(currencyCode).symbol;
}

/**
 * Format a unit cost (per kg, per litre...) without rounding away real cents:
 * 250.5 FCFA shows "250,5 FCFA" instead of "251 FCFA" (audit C-050).
 * Shows at least the currency decimals, at most 2 (4 under 1: 0,385 FCFA per g),
 * and drops useless zeros beyond that.
 */
export function formatUnitCost(
  amount: number,
  currencyCode?: CurrencyCode | string | null,
): string {
  const config = getCurrencyConfig(currencyCode);
  const formatted = new Intl.NumberFormat(config.locale, {
    minimumFractionDigits: config.decimals,
    // Under 1 (0,385 FCFA per g), 2 decimals would still lie: up to 4, as stored.
    maximumFractionDigits: amount !== 0 && Math.abs(amount) < 1 ? 4 : Math.max(config.decimals, 2),
  }).format(amount);

  return config.position === 'before'
    ? `${config.symbol}${formatted}`
    : `${formatted} ${config.symbol}`;
}
