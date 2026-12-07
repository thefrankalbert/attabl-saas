import { LEGACY_SIGNATURE_ACCEPTED_UNTIL, signPayload, verifyPayload } from './signed-payload';

/**
 * "Appareil connu" pour l'alerte de nouvelle connexion (audit Q19).
 *
 * DEFINITION RETENUE: un appareil est connu pour un compte si son navigateur
 * porte un cookie signe par le serveur qui contient la marque de ce compte.
 * Le cookie est pose apres chaque connexion reussie et dure 400 jours (plafond
 * des navigateurs).
 *
 * POURQUOI CE CHOIX. Rien n'est stocke cote serveur sur l'appareil (ni
 * navigateur, ni pays, ni adresse IP): le cookie ne contient qu'une empreinte
 * courte de l'identifiant de compte, et la signature HMAC empeche de fabriquer
 * le cookie d'un autre compte. Un registre d'appareils en base aurait demande de
 * garder un agent utilisateur ou une adresse, donnees personnelles dont l'alerte
 * n'a pas besoin. Le prix assume: vider ses cookies ou changer de navigateur
 * vaut "nouvel appareil" (faux positif sans danger, plafonne a une alerte par
 * heure par la fonction reserver_alerte_nouvelle_connexion).
 *
 * Plusieurs comptes sur un meme navigateur (equipe qui partage une tablette):
 * jusqu'a 5 marques, les plus recentes gardees.
 */

export const APPAREIL_CONNU_COOKIE = 'attabl_appareil';
const APPAREIL_CONNU_TTL_SECONDS = 400 * 24 * 60 * 60;
const LABEL = 'attabl:appareil-connu:v1:';
const COMPTES_MAX = 5;

// Marque d'un compte dans le cookie: les 16 premiers caracteres hexadecimaux de
// son identifiant (UUID). Aucun hachage n'est utile: le cookie entier est deja
// signe (HMAC, signed-payload.ts), donc impossible a fabriquer, il est httpOnly,
// et il ne vit que sur le navigateur du titulaire. 16 caracteres hexadecimaux
// suffisent a distinguer les 5 comptes au plus qu'il retient.
function marqueDuCompte(userId: string): string {
  return userId.replace(/-/g, '').slice(0, 16);
}

interface Marques {
  /** Marques de comptes (identifiant), pour l'alerte de nouvelle connexion. */
  m: string[];
  /** Marques d'adresses saisies (empreinte `cleCompte`), pour la limite par compte. */
  a: string[];
}

function chaines(valeur: unknown): string[] {
  return Array.isArray(valeur) ? valeur.filter((m): m is string => typeof m === 'string') : [];
}

function lireMarques(cookie: string | undefined, maintenant: number): Marques {
  if (!cookie) return { m: [], a: [] };
  // Seul ce cookie (400 jours) garde la longue fenetre de l'ancienne signature (C5).
  const claims = verifyPayload(LABEL, cookie, maintenant, LEGACY_SIGNATURE_ACCEPTED_UNTIL);
  return { m: chaines(claims?.m), a: chaines(claims?.a) };
}

/**
 * Marque d'une ADRESSE saisie a la connexion: les 16 premiers caracteres de
 * `cleCompte(email)`. Champ separe de `m` et borne a 5, pour que remplir l'un
 * n'efface pas l'autre (limite par compte du test d'intrusion, H1).
 */
function marqueAdresse(cleAdresse: string): string {
  return cleAdresse.slice(0, 16);
}

/** Leve si le secret de signature manque (l'appelant decide). */
export function estAppareilConnu(
  cookie: string | undefined,
  userId: string,
  maintenant: number = Date.now(),
): boolean {
  return lireMarques(cookie, maintenant).m.includes(marqueDuCompte(userId));
}

/** Vrai si ce navigateur a deja ouvert une session avec cette adresse. Leve si le secret manque. */
export function estAdresseConnue(
  cookie: string | undefined,
  cleAdresse: string,
  maintenant: number = Date.now(),
): boolean {
  return lireMarques(cookie, maintenant).a.includes(marqueAdresse(cleAdresse));
}

/**
 * Nouvelle valeur du cookie, avec ce compte en tete (et l'adresse saisie si
 * fournie). L'autre champ est conserve tel quel. Leve si le secret manque.
 */
export function marquerAppareilConnu(
  cookie: string | undefined,
  userId: string,
  maintenant: number = Date.now(),
  cleAdresse?: string,
): string {
  const marque = marqueDuCompte(userId);
  const { m, a } = lireMarques(cookie, maintenant);
  const comptes = [marque, ...m.filter((x) => x !== marque)].slice(0, COMPTES_MAX);
  const adresses = cleAdresse
    ? [marqueAdresse(cleAdresse), ...a.filter((x) => x !== marqueAdresse(cleAdresse))].slice(
        0,
        COMPTES_MAX,
      )
    : a;
  return signPayload(
    LABEL,
    { m: comptes, a: adresses },
    APPAREIL_CONNU_TTL_SECONDS * 1000,
    maintenant,
  );
}

/** Valeur du cookie d'appareil dans la requete (routes qui recoivent un `Request`). */
export function cookieAppareilDeLaRequete(request: Request): string | undefined {
  for (const morceau of (request.headers.get('cookie') ?? '').split(';')) {
    const [cle, ...reste] = morceau.trim().split('=');
    if (cle === APPAREIL_CONNU_COOKIE) return reste.join('=');
  }
  return undefined;
}

export function optionsCookieAppareil(): {
  httpOnly: true;
  secure: boolean;
  sameSite: 'lax';
  path: string;
  maxAge: number;
} {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: APPAREIL_CONNU_TTL_SECONDS,
  };
}
