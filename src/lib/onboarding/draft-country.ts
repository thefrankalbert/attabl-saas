import { findClientCountry } from '@/lib/validations/platform-client.schema';

/** Ce que l'inscription preremplissait jusqu'au 2026-12-24, sans le demander. */
const OLD_PREFILL = { country: 'Burkina Faso', currency: 'XOF' };

interface DraftCountry {
  country?: string;
  countryConfirmed?: boolean;
  currency?: string;
}

/**
 * Pays et devise d'un brouillon d'inscription. Un brouillon d'avant le
 * 2026-12-24 porte peut-etre une valeur preremplie que personne n'a choisie :
 * - "Burkina Faso" jamais confirme : redemande ;
 * - tout autre pays a ete saisi : garde, ecrit comme dans la liste ;
 * - XOF jamais confirme : remplace par la devise du pays, ou redemande. Une
 *   autre devise a ete choisie : gardee.
 */
export function resolveDraftCountry(draft: DraftCountry): DraftCountry {
  if (draft.countryConfirmed) return {};
  const typed = draft.country === OLD_PREFILL.country ? '' : (draft.country ?? '').trim();
  const known = typed ? findClientCountry(typed) : undefined;
  const prefilledCurrency = !draft.currency || draft.currency === OLD_PREFILL.currency;
  return {
    country: known?.name ?? typed,
    currency: prefilledCurrency ? (known?.currency ?? '') : draft.currency,
  };
}
