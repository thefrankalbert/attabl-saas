import 'server-only';
import { Redis } from '@upstash/redis';
import { logger } from '@/lib/logger';
import { createAdminClient } from '@/lib/supabase/admin';
import { sendAlerteExploitationEmail } from '@/services/email.service';
import {
  createVeilleBaseService,
  UNE_HEURE_S,
  type EtatPanne,
  type VerdictVeille,
} from '@/services/veille-base.service';

const CLE_DEBUT = 'veille-base:debut';
const CLE_ALERTE = 'veille-base:alerte';
const CLE_ALERTEE = 'veille-base:alertee';
const DELAI_SONDE_MS = 3000;

/** Duree de vie des cles de panne: une cle orpheline finit par disparaitre. */
const SEPT_JOURS_S = 7 * 24 * UNE_HEURE_S;

/** Etat de la panne dans Redis. Exporte pour le test de l'adaptateur. */
export function creerEtatPanne(redis: Redis): EtatPanne {
  return {
    async noterDebut(maintenant) {
      await redis.set(CLE_DEBUT, maintenant.toISOString(), { nx: true, ex: SEPT_JOURS_S });
      return (await redis.get<string>(CLE_DEBUT)) ?? maintenant.toISOString();
    },
    async prendreCreneauAlerte() {
      if ((await redis.set(CLE_ALERTE, '1', { nx: true, ex: UNE_HEURE_S })) !== 'OK') {
        return 'occupe';
      }
      let premier: boolean;
      try {
        premier = (await redis.set(CLE_ALERTEE, '1', { nx: true, ex: SEPT_JOURS_S })) === 'OK';
      } catch (err) {
        // Rend le creneau puis laisse le service basculer sur le repli horaire
        // (un e-mail a la minute 0): sinon la premiere alerte attendrait 1 h.
        await redis.del(CLE_ALERTE).catch(() => undefined);
        throw err;
      }
      return premier ? 'pris_premier' : 'pris';
    },
    async relacherCreneau(premier) {
      await (premier ? redis.del(CLE_ALERTE, CLE_ALERTEE) : redis.del(CLE_ALERTE));
    },
    async finirPanne() {
      // Transaction: les deux cles tombent ensemble, jamais d'"alertee" orpheline.
      const [debut, alertee] = await redis
        .multi()
        .getdel<string>(CLE_DEBUT)
        .getdel<string>(CLE_ALERTEE)
        .exec<[string | null, string | null]>();
      if (!debut) return null;
      // Le verrou horaire (CLE_ALERTE) survit au retour de la base: une base
      // qui oscille envoie au plus une alerte et un "retablie" par heure
      // (mesure du 19/12: 30 e-mails par heure sans cela).
      return { debut, alertee: alertee !== null };
    },
  };
}

function etatRedis(): EtatPanne | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  // Une seule nouvelle tentative: Redis lent ne doit pas retarder le cron de 4 s.
  return creerEtatPanne(new Redis({ url, token, retry: { retries: 1 } }));
}

async function sonderBase(): Promise<boolean> {
  try {
    const { error } = await createAdminClient()
      .from('tenants')
      .select('id')
      .limit(1)
      .abortSignal(AbortSignal.timeout(DELAI_SONDE_MS));
    return !error;
  } catch {
    return false;
  }
}

/** Sonde la base et alerte par e-mail si elle ne repond plus. Ne leve jamais. */
export async function veillerBase(
  maintenant: Date = new Date(),
): Promise<VerdictVeille | 'erreur'> {
  const destinataire = process.env.ALERTE_PANNE_EMAIL?.trim() || null;
  try {
    return await createVeilleBaseService({
      sonderBase,
      etat: etatRedis(),
      envoyer: (sujet, texte) =>
        destinataire
          ? sendAlerteExploitationEmail(destinataire, sujet, texte)
          : Promise.resolve(false),
      destinataire,
    }).veiller(maintenant);
  } catch (err) {
    logger.error('Veille base: echec inattendu', err);
    return 'erreur';
  }
}
