import { resolveTenantTimezone } from '@/lib/timezones';

export interface TenantTimezoneRow {
  id: string;
  slug: string;
  country: string | null;
  timezone: string;
}

export interface TimezoneDrift extends TenantTimezoneRow {
  /** Fuseau que le pays du restaurant donne (`resolveTenantTimezone`). */
  expected: string;
}

/**
 * Restaurants dont le fuseau STOCKE (`tenants.timezone`, lu par la base pour
 * la journee de service des postes de caisse) differe de celui que le pays
 * donne aux ecrans. Un seul calcul pour les deux : `resolveTenantTimezone`.
 * Liste vide = aucun ecart (lot 2 des roles, controle E.0 point 8).
 */
export function findTimezoneDrift(rows: readonly TenantTimezoneRow[]): TimezoneDrift[] {
  return rows
    .map((row) => ({ ...row, expected: resolveTenantTimezone({ country: row.country }) }))
    .filter((row) => row.timezone !== row.expected);
}
