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
const EXPEDITEUR_TRANSFERT = `Attabl <notifications@${DOMAINE}>`;

const BANDEAU = 'Message externe transféré, expéditeur non vérifié';

/** Neutralise retours a la ligne et caracteres de controle (injection d'en-tetes). */
function uneLigne(valeur: string): string {
  return valeur.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();
}

/** Texte tire d'un HTML: scripts et styles retires avec leur contenu, puis toutes les balises. */
function texteDuHtml(html: string): string {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(br|\/p|\/div|\/tr|\/li)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"');
}

/** Verdicts SPF, DKIM, DMARC lus dans Authentication-Results; rien si l'en-tete manque. */
function resumeAuthentification(entetes: Record<string, string> | null): string {
  const cle = Object.keys(entetes ?? {}).find((k) => k.toLowerCase() === 'authentication-results');
  const valeur = cle && entetes ? entetes[cle] : '';
  const verdicts: string[] = [];
  for (const methode of ['spf', 'dkim', 'dmarc']) {
    const m = new RegExp(`\\b${methode}=(\\w+)`, 'i').exec(valeur);
    if (!m) continue;
    const v = m[1].toLowerCase();
    verdicts.push(
      `${methode.toUpperCase()} ${v === 'pass' ? 'reussi' : v === 'fail' ? 'echec' : v}`,
    );
  }
  return verdicts.length ? `Authentification : ${verdicts.join(', ')}` : '';
}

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
   * Point d'appel d'un plafond journalier (decision du proprietaire en attente).
   * Rend "autorise ou non"; par defaut toujours autorise.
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
      const lignes = [BANDEAU];
      const auth = resumeAuthentification(mail.headers);
      if (auth) lignes.push(auth);
      lignes.push(`De : ${uneLigne(mail.from)}`);
      if (nbJointes > 0) {
        lignes.push(`${nbJointes} piece(s) jointe(s) non transferee(s), a lire dans Resend.`);
      }
      const corps = mail.text?.trim() ? mail.text : texteDuHtml(mail.html ?? '');
      const candidat = adresseNue(uneLigne(mail.reply_to?.[0] ?? mail.from));
      const replyTo = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(candidat) ? candidat : undefined;

      // Jamais de HTML recu: texte seul, echappe dans un <pre>, aucun lien cliquable.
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
