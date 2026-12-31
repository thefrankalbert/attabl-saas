// Lecture des sommes du tableau de bord : ce qui se dit, et ce qui ne se dit pas.
import type { Amounts, CollectedMonth, ExpectedMoney } from '@/services/platform-dashboard.service';

export interface Somme {
  /** Unites mineures de `devise`. */
  montant: number;
  devise: 'XOF' | 'EUR' | 'USD';
}

/** La somme a lire en grand (les FCFA s'il y en a), puis les autres devises. */
export function sommesDe({ fcfa, eur, usd }: Amounts): [Somme, ...Somme[]] {
  const toutes: Somme[] = [
    { montant: fcfa, devise: 'XOF' },
    { montant: eur, devise: 'EUR' },
    { montant: usd, devise: 'USD' },
  ];
  const [premiere, ...autres] = toutes.filter((s) => s.montant !== 0);
  return premiere ? [premiere, ...autres] : [toutes[0]];
}

/** Paiements d'une devise etrangere : un pourcentage en FCFA mentirait. */
const enFcfaSeul = (m: Amounts) => m.eur === 0 && m.usd === 0;

/** Ecart en % avec le mois d'avant, ou `null` quand la comparaison ne veut rien dire. */
export function ecart(mois: CollectedMonth[]): number | null {
  const [avant, courant] = mois.slice(-2);
  if (!avant || !courant || avant.fcfa <= 0) return null;
  if (!enFcfaSeul(avant) || !enFcfaSeul(courant)) return null;
  return Math.round(((courant.fcfa - avant.fcfa) / avant.fcfa) * 100);
}

export const totalDe = (mois: CollectedMonth[]): Amounts =>
  mois.reduce((t, m) => ({ fcfa: t.fcfa + m.fcfa, eur: t.eur + m.eur, usd: t.usd + m.usd }), {
    fcfa: 0,
    eur: 0,
    usd: 0,
  });

/** Restaurants dont le montant manque a la somme affichee. */
export const manquants = (m: ExpectedMoney) => m.unknown + m.byCard;

/** Graduations rondes : trois pas de 1, 2 ou 5 fois une puissance de dix. */
export function graduations(max: number): number[] {
  if (max <= 0) return [0];
  const brut = max / 3;
  const puissance = 10 ** Math.floor(Math.log10(brut));
  const pas = ([1, 2, 5, 10].find((n) => n * puissance >= brut) ?? 10) * puissance;
  return Array.from({ length: Math.ceil(max / pas) + 1 }, (_, i) => i * pas);
}

/** La devise de la courbe : les FCFA, sauf si rien n'a ete encaisse en FCFA. */
export function deviseCourbe(mois: CollectedMonth[]): keyof Amounts {
  const total = totalDe(mois);
  if (total.fcfa > 0) return 'fcfa';
  if (total.eur > 0) return 'eur';
  return total.usd > 0 ? 'usd' : 'fcfa';
}

export const estVide = ({ fcfa, eur, usd }: Amounts) => fcfa === 0 && eur === 0 && usd === 0;

/**
 * Le mois qui porte la bulle : aux trois quarts de la courbe, ou la bulle a sa place ;
 * sans paiement ce mois-la, le dernier mois paye. -1 : aucun paiement.
 */
export function moisVedette(valeurs: number[]): number {
  const prefere = Math.floor((valeurs.length - 1) * 0.75);
  return valeurs[prefere] > 0 ? prefere : valeurs.findLastIndex((v) => v > 0);
}
