import { Resend } from 'resend';
import { logger } from '@/lib/logger';
import { journaliserConfigManquante } from '@/lib/config-manquante';
import type { ResendWebhookEvent } from '@/lib/validations/webhooks.schema';
import { escapeHtml } from './email.render';

/**
 * Renvoi des mails recus sur attabl.com (evenement Resend `email.received`)
 * vers la boite du proprietaire.
 *
 * L'adresse de destination vient UNIQUEMENT de `INBOUND_FORWARD_TO` (variable
 * serveur): le depot est public, aucune adresse n'y figure. Variable absente ou
 * invalide = on ne transfere pas, on journalise, le webhook continue.
 *
 * Une seule fois par mail recu: la cle d'idempotence Resend est derivee de
 * l'identifiant du mail recu (Resend memorise la cle 24 h, ce qui couvre ses
 * relances de webhook). Pas de boucle: jamais de mail venant de notre domaine,
 * jamais de mail deja marque par nous, jamais vers une destination en attabl.com.
 */

const DOMAINE = 'attabl.com';
const ENTETE_TRANSFERT = 'x-attabl-transfert';
/** Etiquette Resend du renvoi: la route ignore ses rebonds et plaintes. */
export const TAG_TRANSFERT = 'transfert-recu';
const EXPEDITEUR_TRANSFERT = `Transfert attabl.com <notifications@${DOMAINE}>`;

const BANDEAU = 'Message externe transfere, expediteur non verifie';

/** Neutralise retours a la ligne et caracteres de controle (injection d'en-tetes). */
function uneLigne(valeur: string): string {
  return valeur.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();
}

const HTML_NON_TRANSFERE =
  'Contenu HTML non transfere par securite, a lire dans Resend (Emails recus).';

export type IssueTransfert = 'transfere' | 'ignore';

function adresseNue(valeur: string): string {
  const entre = /<([^<>]+)>/.exec(valeur);
  return (entre ? entre[1] : valeur).trim().toLowerCase();
}

const enDomaine = (adresse: string) =>
  adresse.endsWith(`@${DOMAINE}`) || adresse.endsWith(`.${DOMAINE}`);

/** Rapports DMARC et mails vers dmarc@: bruyants, quotidiens, jamais transferes. */
function estDmarc(destinataires: string[], expediteur: string, sujet: string): boolean {
  return (
    destinataires.some((d) => d.startsWith('dmarc@')) ||
    /^report domain:/i.test(sujet) ||
    /dmarc/i.test(expediteur)
  );
}

export interface InboundForwardDeps {
  /** Client Resend (injecte par les tests). */
  resend?: Pick<Resend, 'emails'>;
  /**
   * Plafond journalier, branche par la route sur `transfertRecuAutorise`
   * (25 par 24 h, une seule fois par mail). Rend "autorise ou non"; par defaut
   * toujours autorise.
   */
  transfertAutorise?: () => Promise<boolean>;
}

export function createInboundForwardService(deps: InboundForwardDeps = {}) {
  return {
    async transferer(event: ResendWebhookEvent): Promise<IssueTransfert> {
      const data = event.data;
      const idRecu = data?.email_id;
      if (!idRecu) {
        logger.warn('Transfert mail recu: identifiant du mail absent, ignore');
        return 'ignore';
      }

      const destination = (process.env.INBOUND_FORWARD_TO ?? '').trim().toLowerCase();
      if (!destination) {
        logger.warn('Transfert mail recu: INBOUND_FORWARD_TO absent, mail non transfere');
        return 'ignore';
      }
      if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(destination) || enDomaine(destination)) {
        logger.warn('Transfert mail recu: INBOUND_FORWARD_TO invalide, mail non transfere');
        return 'ignore';
      }

      const apiKey = process.env.RESEND_API_KEY;
      if (!apiKey && !deps.resend) {
        journaliserConfigManquante(
          'Transfert mail recu: RESEND_API_KEY absent, mail non transfere',
        );
        return 'ignore';
      }
      const resend = deps.resend ?? new Resend(apiKey);

      const destinataires = (data?.to ?? []).map(adresseNue);
      const expediteur = adresseNue(data?.from ?? '');
      if (enDomaine(expediteur)) return 'ignore';
      if (estDmarc(destinataires, expediteur, data?.subject ?? '')) return 'ignore';

      if (!(await (deps.transfertAutorise ?? (async () => true))())) {
        logger.warn('Transfert mail recu: plafond atteint, mail non transfere');
        return 'ignore';
      }

      const { data: mail, error: erreurLecture } = await resend.emails.receiving.get(idRecu);
      if (erreurLecture || !mail) {
        throw new Error(`Lecture du mail recu impossible: ${erreurLecture?.message ?? 'vide'}`);
      }
      const entetes = Object.keys(mail.headers ?? {}).map((k) => k.toLowerCase());
      if (entetes.includes(ENTETE_TRANSFERT)) return 'ignore';

      const prefixe =
        (mail.received_for ?? []).map(adresseNue).find(enDomaine) ??
        destinataires.find(enDomaine) ??
        DOMAINE;
      const sujet = uneLigne(`[${prefixe}] ${mail.subject || '(sans objet)'}`);
      const nbJointes = mail.attachments.length;
      const candidat = adresseNue(uneLigne(mail.reply_to?.[0] ?? mail.from));
      const replyTo = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(candidat) ? candidat : undefined;
      const lignes = [BANDEAU];
      lignes.push(`De : ${uneLigne(mail.from)}`);
      if (replyTo) lignes.push(`Repondre ecrira a : ${replyTo}`);
      if (nbJointes > 0) {
        lignes.push(
          `${nbJointes} piece(s) jointe(s) non transferee(s), a lire dans Resend (Emails recus).`,
        );
      }
      // Le HTML recu n'est jamais lu ni converti: texte seul, sinon une phrase fixe.
      const corps = mail.text?.trim() ? mail.text : HTML_NON_TRANSFERE;

      // Jamais de HTML recu: texte seul, echappe dans un <pre>, aucun lien masque (URL ecrites telles quelles).
      const texte = `${lignes.join('\n')}\n\n${corps}`;
      const { error } = await resend.emails.send(
        {
          from: EXPEDITEUR_TRANSFERT,
          to: [destination],
          ...(replyTo ? { replyTo } : {}),
          tags: [{ name: 'type', value: TAG_TRANSFERT }],
          subject: sujet,
          headers: { [ENTETE_TRANSFERT]: '1' },
          text: texte,
          html: `<pre style="white-space:pre-wrap;font-family:inherit">${escapeHtml(texte)}</pre>`,
        },
        { idempotencyKey: `transfert-recu-${idRecu}` },
      );
      if (error) {
        throw new Error(`Envoi du transfert impossible: ${error.message}`);
      }
      return 'transfere';
    },
  };
}
