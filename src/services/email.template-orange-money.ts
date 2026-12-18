/**
 * Gabarits des courriels de l'abonnement Orange Money : rappel de
 * renouvellement (restaurant) et alerte d'exception (equipe ATTABL).
 * Fichier a part : email.templates.ts depasse deja 400 lignes.
 */

import { escapeHtml, FOOTER, wrap, card, cta } from './email.render';
import type { EmailContent } from './email.templates';
import type { MobileMoneyAlertEmailData, RenewalReminderEmailData } from './email.types';

/** Espaces simples (pas d'espace insecable): le courriel reste lisible partout. */
function groupThousands(amount: number): string {
  return String(Math.round(amount)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

const SUPPORT_EMAIL = 'support@attabl.com';

/** Rappel neutre : aucune consigne de paiement, ATTABL renouvelle a la main. */
function buildContactReminderEmail(data: RenewalReminderEmailData): EmailContent {
  const safeName = escapeHtml(data.restaurantName);
  const title = `Votre abonnement se termine le ${data.periodEndLabel}.`;
  const subject = `${data.restaurantName} - ${title}`;
  const body = `Votre offre ${data.planLabel} court jusqu'au ${data.periodEndLabel}. Contactez ATTABL pour renouveler : ${SUPPORT_EMAIL}.`;
  const html = wrap(
    title,
    card(
      `<p style="margin:0 0 4px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;color:#6b7280;">${safeName}</p>
          <p style="margin:0 0 16px;font-size:20px;font-weight:600;color:#111827;">${escapeHtml(title)}</p>
          <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#4b5563;">${escapeHtml(body)}</p>
          ${cta(`mailto:${SUPPORT_EMAIL}`, 'Contacter ATTABL')}`,
    ),
  );
  const text = `${data.restaurantName} - ${title}\n\n${body}\n\n${FOOTER}`;
  return { subject, html, text };
}

export function buildRenewalReminderEmail(data: RenewalReminderEmailData): EmailContent {
  if (data.renewWith === 'contact') return buildContactReminderEmail(data);
  const safeName = escapeHtml(data.restaurantName);
  const amount = `${groupThousands(data.amount)} FCFA`;
  const title =
    data.daysLeft <= 1
      ? "Votre abonnement se termine aujourd'hui."
      : `Votre abonnement se termine dans ${data.daysLeft} jours.`;
  const subject = `${data.restaurantName} - ${title}`;
  const body = `Votre offre ${data.planLabel} court jusqu'au ${data.periodEndLabel}. Pour continuer sans coupure, payez ${amount} par Orange Money depuis votre page Abonnement. La vérification est automatique.`;
  const html = wrap(
    `Payez ${amount} par Orange Money pour garder vos commandes.`,
    card(
      `<p style="margin:0 0 4px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;color:#6b7280;">${safeName}</p>
          <p style="margin:0 0 16px;font-size:20px;font-weight:600;color:#111827;">${escapeHtml(title)}</p>
          <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#4b5563;">${escapeHtml(body)}</p>
          ${cta(data.subscriptionUrl, 'Payer mon abonnement')}`,
    ),
  );
  const text = `${data.restaurantName} - ${title}\n\n${body}\n\n${data.subscriptionUrl}\n\n${FOOTER}`;
  return { subject, html, text };
}

export function buildMobileMoneyAlertEmail(data: MobileMoneyAlertEmailData): EmailContent {
  const subject = 'ATTABL - Paiements Orange Money à regarder';
  const items = data.lines.map((l) => `<li style="margin:0 0 8px;">${escapeHtml(l)}</li>`).join('');
  const html = wrap(
    subject,
    card(
      `<p style="margin:0 0 16px;font-size:20px;font-weight:600;color:#111827;">À regarder</p>
          <ul style="margin:0 0 20px;padding-left:18px;font-size:15px;line-height:1.6;color:#4b5563;">${items}</ul>
          ${cta(data.consoleUrl, 'Ouvrir la console')}`,
    ),
  );
  const text = `${subject}\n\n${data.lines.map((l) => `- ${l}`).join('\n')}\n\n${data.consoleUrl}\n\n${FOOTER}`;
  return { subject, html, text };
}
