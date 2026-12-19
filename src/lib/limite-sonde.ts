/**
 * Limite par adresse des points techniques publics en lecture (/api/health,
 * /api/version), reserve du Short securite du 19/12/2026: 600 appels par
 * minute et par adresse.
 *
 * EN MEMOIRE, sans Redis, expres (controle Opus de la PR #694):
 * - ces routes ne font aucun travail couteux: un limiteur Upstash coutait au
 *   moins une commande par appel, la ou /api/version n'en coutait aucune;
 * - les previews n'ont pas Redis: le limiteur partage y refusait tout (429);
 * - la sonde Sentry ne peut donc jamais etre bloquee par une panne de Redis.
 * Genereux: onglets admin (une fois par minute et a chaque retour sur
 * l'onglet), sonde Sentry (5 min) et promote-prod.sh derriere une meme adresse
 * d'operateur mobile.
 * shortcut: compteur par instance, pas global; une rafale repartie sur
 * plusieurs instances passe plus haut. Passer a une regle de debit Vercel
 * Firewall si une vraie attaque se presente.
 */
const FENETRE_MS = 60_000;
export const PLAFOND_SONDE = 600;
/** Borne la memoire: au-dela, on repart de zero (une rafale d'adresses ne fait pas grossir l'instance). */
const MAX_ADRESSES = 10_000;

const compteurs = new Map<string, { debut: number; n: number }>();

export function sondeAutorisee(adresse: string, maintenant: number = Date.now()): boolean {
  const compteur = compteurs.get(adresse);
  if (!compteur || maintenant - compteur.debut >= FENETRE_MS) {
    if (!compteur && compteurs.size >= MAX_ADRESSES) compteurs.clear();
    compteurs.set(adresse, { debut: maintenant, n: 1 });
    return true;
  }
  compteur.n++;
  return compteur.n <= PLAFOND_SONDE;
}
