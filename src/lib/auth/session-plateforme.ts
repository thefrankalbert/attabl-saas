import type { SupabaseClient, User } from '@supabase/supabase-js';

import { getTranslations } from 'next-intl/server';
import { latestAmrTimestamp, MFA_REQUIRED_MESSAGE } from '@/lib/auth/mfa-assurance';
import { REVERIFICATION_CODE } from '@/lib/auth/reverification-code';
import { logger } from '@/lib/logger';

/**
 * Preuve de session d'un compte de PLATEFORME (super administrateur), regle
 * unique appliquee a tout le perimetre "mode dieu": console plateforme,
 * retours beta, command center, proprietaire virtuel d'un restaurant.
 *
 * Trois conditions, toutes necessaires:
 *   1. session aal2 (revendication `aal` du jeton, verifiee);
 *   2. tous les facteurs verifies du compte sont approuves
 *      (`public.facteurs_plateforme_conformes()`, PR A) : un facteur ajoute
 *      par un attaquant ne donne aucun droit de plateforme;
 *   3. dernier code TOTP saisi dans la fenetre demandee. On lit l'entree
 *      `totp` de `amr`, pas `iat` (qui avance a chaque rafraichissement) :
 *      GoTrue re-horodate `totp` a chaque verification reussie, meme en aal2,
 *      et la conserve au rafraichissement (mesure v2.199.0).
 *
 * ECHEC FERME : jeton illisible, erreur de l'appel SQL, valeur inattendue ->
 * refus.
 */

/** Duree maximale depuis le dernier code, pour tout le perimetre plateforme. */
export const FENETRE_PLATEFORME_SECONDES = 12 * 60 * 60;
/** Fenetre des gestes sensibles (suspension, suppression, remise a zero...). */
export const FENETRE_SENSIBLE_SECONDES = 15 * 60;

/** Repli hors requete (tests, taches): la langue vient de la requete en temps normal. */
const REVERIFICATION_MESSAGE_REPLI =
  'Pour votre securite, confirmez a nouveau votre code : rechargez la page.';

async function messageReverification(): Promise<string> {
  try {
    return (await getTranslations('mfa'))('reverificationRequired');
  } catch {
    return REVERIFICATION_MESSAGE_REPLI;
  }
}

export type RaisonRefusPlateforme =
  /** Niveau de session illisible (jeton invalide). Pas d'invite : echec ferme. */
  | 'niveau_illisible'
  /** Session aal1: le code n'a pas encore ete saisi. */
  | 'mfa_requise'
  /** aal2 mais un facteur verifie n'est pas approuve (ou aucun facteur). */
  | 'facteur_non_conforme'
  /** aal2 et facteurs conformes, mais le dernier code est trop ancien. */
  | 'reverification_requise';

export type VerdictSessionPlateforme = { ok: true } | { ok: false; raison: RaisonRefusPlateforme };

export interface OptionsSessionPlateforme {
  /** Age maximal du dernier code TOTP (12 h par defaut). */
  recentWithinSeconds?: number;
  /** Horloge injectable (tests). */
  nowSeconds?: number;
}

/**
 * Type local strict de l'appel SQL : la fonction vient de la PR A et n'est pas
 * encore dans `database.generated.ts`. A supprimer au regeneration des types.
 */
interface ClientFacteursConformes {
  rpc(fn: 'facteurs_plateforme_conformes'): PromiseLike<{ data: boolean | null; error: unknown }>;
}

export async function verifierSessionPlateforme(
  supabase: Pick<SupabaseClient, 'auth' | 'rpc'>,
  user: Pick<User, 'id'>,
  options: OptionsSessionPlateforme = {},
): Promise<VerdictSessionPlateforme> {
  const { recentWithinSeconds = FENETRE_PLATEFORME_SECONDES, nowSeconds = Date.now() / 1000 } =
    options;

  let aal: unknown;
  let amr: unknown;
  try {
    const { data, error } = await supabase.auth.getClaims();
    if (error || !data) return { ok: false, raison: 'niveau_illisible' };
    aal = data.claims.aal;
    amr = data.claims.amr;
  } catch {
    return { ok: false, raison: 'niveau_illisible' };
  }
  if (aal === 'aal1') return { ok: false, raison: 'mfa_requise' };
  if (aal !== 'aal2') return { ok: false, raison: 'niveau_illisible' };

  try {
    const { data, error } = await (supabase as unknown as ClientFacteursConformes).rpc(
      'facteurs_plateforme_conformes',
    );
    if (error || data !== true) {
      if (error)
        logger.error('facteurs_plateforme_conformes: appel impossible', error, {
          userId: user.id,
        });
      else logger.warn('Facteur de plateforme non approuve: acces refuse', { userId: user.id });
      return { ok: false, raison: 'facteur_non_conforme' };
    }
  } catch (err) {
    logger.error('facteurs_plateforme_conformes: appel impossible', err, { userId: user.id });
    return { ok: false, raison: 'facteur_non_conforme' };
  }

  const dernierCode = latestAmrTimestamp(amr, 'totp');
  if (dernierCode === null || nowSeconds - dernierCode > recentWithinSeconds) {
    return { ok: false, raison: 'reverification_requise' };
  }
  return { ok: true };
}

/**
 * Corps du refus 403 d'une session de plateforme (routes et actions). Le message
 * de reverification est localise (FR/EN) : les routes qui n'ouvrent pas la boite
 * l'affichent tel quel, et le rechargement de la page renvoie vers /auth/mfa.
 */
export async function refusPlateforme(
  raison: RaisonRefusPlateforme,
): Promise<{ error: string; code?: string }> {
  return raison === 'reverification_requise'
    ? { error: await messageReverification(), code: REVERIFICATION_CODE }
    : { error: MFA_REQUIRED_MESSAGE };
}
