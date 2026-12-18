/**
 * Lecture d'un SMS de RECEPTION Orange Money Burkina.
 *
 * Format observe sur un vrai SMS (capture du proprietaire, 2026-12-12), ici
 * avec des valeurs INVENTEES (le depot est public) :
 *   "Cher client, vous avez recu 12500.0 FCFA, Frais:  FCFA, Taxe: FCFA de
 *    70112233 NOM. Votre solde est de 48210.50 FCFA. ID Trans:
 *    CI261201.0930.11223344. Merci d'utiliser Orange Money."
 *
 * Regle : tout ce qui n'est pas reconnu avec certitude rend `null` (le SMS est
 * ignore et la declaration finit dans la console). Mieux vaut un paiement a
 * regarder qu'un abonnement prolonge sur une lecture approximative.
 */

export interface OrangeMoneyReceipt {
  /** Montant recu en FCFA entiers. */
  amount: number;
  /** Numero de transaction normalise (majuscules, sans espaces). */
  transactionRef: string;
  /** Numero du payeur (chiffres seuls), si present. */
  payerMsisdn: string | null;
  /** Nouveau solde annonce, en CENTIMES de FCFA (jamais stocke en clair). */
  balanceCents: number | null;
  /** Texte du SMS SANS le solde, seule forme stockee. */
  bodyRedacted: string;
}

const TRANSACTION_REF = /^[A-Z0-9][A-Z0-9._-]{5,39}$/;

/** Forme canonique d'un numero de transaction, la meme pour le SMS et le restaurant. */
export function normalizeTransactionRef(raw: string): string | null {
  let ref = raw.slice(0, 100).normalize('NFKC').replace(/\s+/g, '').toUpperCase();
  // Points finaux retires sans expression reguliere (pas de retour arriere).
  while (ref.endsWith('.')) ref = ref.slice(0, -1);
  return TRANSACTION_REF.test(ref) ? ref : null;
}

/** "12500.0" -> 12500 ; "12 500" -> 12500 ; decimale non nulle -> null. */
function parseFcfa(raw: string): number | null {
  const compact = raw.replace(/[\s  ]/g, '');
  const m = /^(\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,](\d{1,2}))?$/.exec(compact);
  if (!m) return null;
  if (m[2] && Number(m[2]) !== 0) return null;
  const value = Number(m[1].replace(/[.,]/g, ''));
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** "48210.50" -> 4821050 ; "48 210" -> 4821000 ; illisible -> null. */
/** Solde en centimes : "48 210,50", "48210.5" ou "48.210" ; illisible -> null. */
export function parseBalanceCents(raw: string): number | null {
  const compact = raw.replace(/[\s  ]/g, '').replace(/[.,]$/, '');
  const decimal = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(compact);
  let cents: number;
  if (/^\d{1,3}(?:[.,]\d{3})+$/.test(compact)) {
    cents = Number(compact.replace(/[.,]/g, '')) * 100;
  } else if (decimal) {
    cents = Number(decimal[1]) * 100 + Number((decimal[2] ?? '0').padEnd(2, '0'));
  } else {
    return null;
  }
  return Number.isSafeInteger(cents) ? cents : null;
}

// Le solde peut etre annonce par une formule longue ("votre nouveau solde
// Orange Money est de ...") : jusqu'a 60 caracteres entre le mot et le chiffre.
export function redactBalance(text: string): string {
  return text.replace(/(solde[^0-9]{0,60}?)\d[\d\s.,  ]*/gi, '$1[masque] ');
}

function readBalanceCents(body: string): number | null {
  // Quantificateurs bornes : un SMS anormal ne peut pas faire exploser le temps de lecture.
  const m = /solde[^0-9]{0,60}?(\d[\d\s.,  ]{0,30}?)\s{0,5}FCFA/i.exec(body);
  return m ? parseBalanceCents(m[1]) : null;
}

export function parseOrangeMoneyReceipt(text: string): OrangeMoneyReceipt | null {
  // Un SMS fait au plus quelques centaines de caracteres.
  if (text.length > 2000) return null;
  const body = text.normalize('NFKC');
  // Reception seulement : "vous avez recu" / "recu" accentue. Un envoi, un retrait ou un
  // message promotionnel ne correspond pas.
  const amountMatch = /vous avez re[cç]u\s{1,5}([\d\s.,  ]{1,30}?)\s{0,5}FCFA/i.exec(body);
  const refMatch = /ID\s*Trans\s*:\s*([A-Za-z0-9][A-Za-z0-9._-]{5,40})/i.exec(body);
  if (!amountMatch || !refMatch) return null;

  const amount = parseFcfa(amountMatch[1]);
  const transactionRef = normalizeTransactionRef(refMatch[1]);
  if (amount === null || transactionRef === null) return null;

  const payerMatch = /FCFA\s+de\s+\+?(\d{6,15})\b/i.exec(body);
  return {
    amount,
    transactionRef,
    payerMsisdn: payerMatch ? payerMatch[1] : null,
    balanceCents: readBalanceCents(body),
    bodyRedacted: redactBalance(body).slice(0, 600),
  };
}
