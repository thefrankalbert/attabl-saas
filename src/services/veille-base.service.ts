import { logger } from '@/lib/logger';

/**
 * Alerte par e-mail quand la base de production ne repond plus.
 *
 * Panne du 17/12/2026: la base est restee injoignable 25 h. Les alertes Sentry
 * sont parties mais sont restees non lues, noyees dans le bruit. Ce service
 * est appele par une tache qui tourne chaque minute. Il sonde la base et
 * envoie un e-mail par Resend (independant de la base) seulement si la panne
 * dure depuis au moins SEUIL_PANNE_MS: une sonde ratee isolee ou une base qui
 * oscille n'envoie rien. Ensuite, au plus un e-mail par heure, puis un e-mail
 * "retablie" si une alerte est vraiment partie. Le verrou horaire survit au
 * retour de la base: une base qui oscille envoie au plus une alerte et un
 * "retablie" par heure. Contrepartie assumee (quota Resend partage avec les
 * e-mails clients): une rechute dans l'heure qui suit l'alerte n'est signalee
 * qu'a l'expiration du verrou, et pas du tout si elle finit avant. L'e-mail
 * "retablie" le dit; Sentry et les journaux gardent la trace.
 *
 * L'etat de la panne vit dans Redis (Upstash), pas dans la base en panne.
 * Sans Redis (cas rare: Redis ET base en panne), repli sans etat: un e-mail
 * par heure, a la minute 0, des qu'une sonde echoue, sans seuil ni e-mail
 * "retablie". Choix assume: mieux vaut une fausse alerte qu'une panne muette.
 */

export const UNE_HEURE_S = 3600;
/**
 * 3 sondes consecutives en echec (minutes 0, 1 et 2). La marge de 10 s absorbe
 * le decalage d'heure de depart du cron d'une minute a l'autre.
 */
export const SEUIL_PANNE_MS = 2 * 60_000 - 10_000;

export interface FinDePanne {
  debut: string;
  /** Une alerte de panne est-elle partie pendant cette panne ? */
  alertee: boolean;
}

/**
 * Creneau horaire d'alerte: 'occupe' (deja pris dans l'heure), 'pris', ou
 * 'pris_premier' (premiere alerte de cette panne: "alertee" vient d'etre posee).
 */
export type CreneauAlerte = 'occupe' | 'pris' | 'pris_premier';

export interface EtatPanne {
  /** Note le debut de la panne s'il n'est pas deja note; renvoie le debut (ISO). */
  noterDebut(maintenant: Date): Promise<string>;
  /**
   * Vrai une fois par fenetre d'une heure (verrou avec expiration). Note en
   * meme temps qu'une alerte part pour la panne en cours, pour que le
   * "retablie" ne se perde pas si la base revient pendant l'envoi.
   */
  prendreCreneauAlerte(): Promise<CreneauAlerte>;
  /**
   * Rend le creneau apres un envoi refuse: la minute suivante reessaie.
   * "alertee" n'est effacee que si cet envoi etait la premiere alerte: une
   * alerte deja recue garde son e-mail "retablie".
   */
  relacherCreneau(premier: boolean): Promise<void>;
  /** Efface la panne en cours; null s'il n'y en avait pas. */
  finirPanne(): Promise<FinDePanne | null>;
}

export interface VeilleBaseDeps {
  sonderBase(): Promise<boolean>;
  /** null quand Redis n'est pas configure. */
  etat: EtatPanne | null;
  envoyer(sujet: string, texte: string): Promise<boolean>;
  /** Adresse d'alerte; sans elle, rien ne peut partir (erreur journalisee). */
  destinataire: string | null;
}

export type VerdictVeille =
  | 'base_ok'
  | 'base_retablie'
  | 'panne_en_observation'
  | 'panne_alerte_envoyee'
  | 'panne_alerte_echouee'
  | 'panne_deja_signalee'
  | 'panne_sans_destinataire';

function dureeLisible(debutIso: string, fin: Date): string {
  const minutes = Math.max(0, Math.round((fin.getTime() - Date.parse(debutIso)) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export function createVeilleBaseService(deps: VeilleBaseDeps) {
  async function signalerPanne(maintenant: Date): Promise<VerdictVeille> {
    let debut = maintenant.toISOString();
    let creneau = maintenant.getUTCMinutes() === 0;
    let premier = false;
    let avecEtat = false;
    if (deps.etat) {
      try {
        debut = await deps.etat.noterDebut(maintenant);
        if (maintenant.getTime() - Date.parse(debut) < SEUIL_PANNE_MS) {
          return 'panne_en_observation';
        }
        const pris = await deps.etat.prendreCreneauAlerte();
        creneau = pris !== 'occupe';
        premier = pris === 'pris_premier';
        avecEtat = true;
      } catch (err) {
        // Redis en panne aussi: repli sans etat, un e-mail par heure.
        logger.warn('Veille base: etat Redis illisible, repli horaire', { error: String(err) });
      }
    }
    if (!creneau) return 'panne_deja_signalee';
    if (!deps.destinataire) {
      logger.error('Veille base: base injoignable mais ALERTE_PANNE_EMAIL absent, aucune alerte');
      return 'panne_sans_destinataire';
    }
    const envoye = await deps.envoyer(
      'ATTABL : la base de production ne repond plus',
      `La base de production ATTABL ne repond plus depuis ${debut} (UTC), soit ${dureeLisible(debut, maintenant)}.\n` +
        `Les clients ne peuvent plus commander ni se connecter.\n` +
        `Verifier le tableau de bord Supabase et https://status.supabase.com.\n` +
        `Cette alerte est renvoyee chaque heure tant que la panne dure.`,
    );
    if (envoye) return 'panne_alerte_envoyee';
    if (avecEtat && deps.etat) {
      try {
        await deps.etat.relacherCreneau(premier);
      } catch (err) {
        // Le prochain essai attendra l'heure suivante: seul canal d'alerte, donc error.
        logger.error('Veille base: creneau non rendu apres un envoi refuse', {
          error: String(err),
        });
      }
    }
    return 'panne_alerte_echouee';
  }

  async function signalerRetour(maintenant: Date): Promise<VerdictVeille> {
    if (!deps.etat) return 'base_ok';
    let fin: FinDePanne | null;
    try {
      fin = await deps.etat.finirPanne();
    } catch (err) {
      logger.warn('Veille base: fin de panne non lue', { error: String(err) });
      return 'base_ok';
    }
    // Pas d'e-mail "retablie" pour une panne qui n'a jamais ete signalee.
    if (!fin?.alertee) return 'base_ok';
    if (deps.destinataire) {
      await deps.envoyer(
        'ATTABL : la base de production repond de nouveau',
        `La base de production ATTABL repond de nouveau. Panne de ${dureeLisible(fin.debut, maintenant)} (debut ${fin.debut} UTC).\n` +
          `Verifier les taches planifiees et les paiements de la periode.\n` +
          `Attention : si la base retombe en panne dans l'heure qui suit la derniere alerte, ` +
          `la nouvelle alerte n'arrivera qu'a la fin de cette heure (ou pas du tout si la panne est plus courte). ` +
          `Surveiller le tableau de bord Supabase en cas de doute.`,
      );
    }
    return 'base_retablie';
  }

  return {
    async veiller(maintenant: Date): Promise<VerdictVeille> {
      const ok = await deps.sonderBase();
      return ok ? signalerRetour(maintenant) : signalerPanne(maintenant);
    },
  };
}
