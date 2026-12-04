import { toMinorUnits } from '@/lib/utils/money';

interface LineForAmounts {
  quantity: number;
  /** Unit price, already in integer MINOR units. */
  price_at_order: number;
  /** Options with their price in MAJOR units (as on the menu). */
  modifiers: ReadonlyArray<{ price?: number | null }>;
}

interface PartsForAmounts {
  tax_amount?: number;
  service_charge_amount?: number;
  discount_amount?: number;
}

export interface MinorOrderAmounts {
  subtotal: number;
  tax: number;
  serviceCharge: number;
  discount: number;
  total: number;
}

/**
 * Order amounts in integer MINOR units, with the same formula as the database
 * check of create_order_with_items (supabase/migrations-differees/
 * A_DATER_creation_commande_total_verifie.sql):
 *   line     = quantity x (price + options converted once per line)
 *   subtotal = sum of lines
 *   total    = max(0, subtotal - discount) + tax + service charge
 * The parts (tax, service, discount) arrive in MAJOR units already rounded to
 * the currency by calculateOrderTotal.
 */
export function minorOrderAmounts(
  lines: ReadonlyArray<LineForAmounts>,
  parts: PartsForAmounts,
  currency: string,
): MinorOrderAmounts {
  const subtotal = lines.reduce((sum, line) => {
    const options = line.modifiers.reduce((acc, m) => acc + Number(m.price ?? 0), 0);
    return sum + line.quantity * (line.price_at_order + toMinorUnits(options, currency));
  }, 0);
  const tax = toMinorUnits(parts.tax_amount ?? 0, currency);
  const serviceCharge = toMinorUnits(parts.service_charge_amount ?? 0, currency);
  const discount = toMinorUnits(parts.discount_amount ?? 0, currency);
  return {
    subtotal,
    tax,
    serviceCharge,
    discount,
    total: Math.max(0, subtotal - discount) + tax + serviceCharge,
  };
}
