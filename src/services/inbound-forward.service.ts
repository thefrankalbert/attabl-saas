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
const EXPEDITEUR_TRANSFERT = `Attabl <notifications@${DOMAINE}>`;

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

      const { data: mail, error: erreurLecture } = await resend.emails.receiving.get(idRecu);
      if (erreurLecture || !mail) {
        throw new Error(`Lecture du mail recu impossible: ${erreurLecture?.message ?? 'vide'}`);
      }
      const entetes = Object.keys(mail.headers ?? {}).map((k) => k.toLowerCase());
      if (entetes.includes(ENTETE_TRANSFERT)) return 'ignore';

      const prefixe = destinataires[0] ?? DOMAINE;
      const sujet = `[${prefixe}] ${mail.subject || '(sans objet)'}`.replace(/[\r\n]+/g, ' ');
      const nbJointes = mail.attachments.length;
      const note =
        nbJointes > 0
          ? `${nbJointes} piece(s) jointe(s) non transferee(s), a lire dans Resend.`
          : '';
      const entete = `De : ${mail.from}`;
      const replyTo = adresseNue(mail.reply_to?.[0] ?? mail.from);

      const { error } = await resend.emails.send(
        {
          from: EXPEDITEUR_TRANSFERT,
          to: [destination],
          replyTo,
          subject: sujet,
          headers: { [ENTETE_TRANSFERT]: '1' },
          text: [entete, note, '', mail.text ?? ''].filter((l, i) => i === 2 || l).join('\n'),
          html: `<p>${escapeHtml(entete)}</p>${note ? `<p>${escapeHtml(note)}</p>` : ''}${
            mail.html ?? `<pre>${escapeHtml(mail.text ?? '')}</pre>`
          }`,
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
