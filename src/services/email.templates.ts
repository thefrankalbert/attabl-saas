/**
 * Email Service - Message templates.
 *
 * Pure builders that turn typed email data into { subject, html, text }.
 */

import frMessages from '@/messages/fr-FR.json';
import { posteLabelKey } from '@/lib/permission-catalogue-ui';
import { POSTE_CODES, type Poste } from '@/types/permission.types';
import {
  escapeHtml,
  FOOTER,
  wrap,
  card,
  cta,
  unsubscribeFooter,
  unsubscribeFooterText,
} from './email.render';
import type {
  WelcomeEmailData,
  WelcomeOnboardingEmailData,
  PasswordResetEmailData,
  ClientActivationEmailData,
  EmailChangeEmailData,
  EmailChangeApprovalEmailData,
  AccountExistsEmailData,
  SignupPasswordRejectedEmailData,
  SignupFailedEmailData,
  TeamInvitationEmailData,
  LowStockAlertEmailData,
  TrialEndReminderEmailData,
  MarketingEmailData,
} from './email.types';

export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

const SUPPORT_EMAIL = 'support@attabl.com';

/** E-mail de confirmation d'adresse, envoye a l'inscription. */
export function buildWelcomeEmail(data: WelcomeEmailData): EmailContent {
  const rawUrl = escapeHtml(data.confirmationUrl);

  const html = wrap(
    'Un clic pour activer votre compte ATTABL.',
    card(
      `<p style="margin:0 0 12px;font-size:22px;font-weight:600;line-height:1.3;color:#111827;">Confirmez votre adresse e-mail</p>
          <p style="margin:0;font-size:15px;line-height:1.6;color:#4b5563;">Merci d'avoir créé votre compte ATTABL. Confirmez votre adresse pour activer votre compte et ouvrir votre tableau de bord.</p>
          ${cta(data.confirmationUrl, 'Confirmer mon adresse')}
          <p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#6b7280;">Ce lien est valable 1 heure. Si vous n'avez pas créé de compte ATTABL, ignorez cet e-mail : rien ne sera activé.</p>
          <p style="margin:16px 0 0;padding-top:16px;border-top:1px solid #f3f4f6;font-size:12px;line-height:1.6;color:#6b7280;word-break:break-all;">Le bouton ne fonctionne pas ? Copiez ce lien dans votre navigateur :<br />${rawUrl}</p>`,
    ),
  );

  const text = `Confirmez votre adresse e-mail\n\nMerci d'avoir créé votre compte ATTABL. Confirmez votre adresse pour activer votre compte :\n${data.confirmationUrl}\n\nCe lien est valable 1 heure. Si vous n'avez pas créé de compte ATTABL, ignorez cet e-mail.\n\n${FOOTER}`;

  return { subject: 'Confirmez votre adresse e-mail pour ATTABL', html, text };
}

const FIRST_STEPS: { title: string; body: string }[] = [
  {
    title: 'Créez votre carte',
    body: 'Ajoutez vos articles, vos prix et vos photos. Vos clients la verront sur leur téléphone.',
  },
  {
    title: 'Imprimez vos QR codes',
    body: 'Un QR code par table. Le client scanne, choisit et commande sans attendre.',
  },
  {
    title: 'Invitez votre équipe',
    body: 'Serveurs, cuisine et caisse reçoivent chacun les commandes qui les concernent.',
  },
];

/** Lignes HTML des etapes, construites une fois a partir du texte fixe ci-dessus. */
const FIRST_STEPS_HTML = FIRST_STEPS.map(
  ({ title, body }, i) =>
    '<tr><td valign="top" style="width:28px;padding:0 12px 16px 0;"><div style="width:24px;height:24px;border-radius:12px;background:#111827;color:#fff;font-size:12px;font-weight:600;line-height:24px;text-align:center;">' +
    String(i + 1) +
    '</div></td><td valign="top" style="padding:0 0 16px;"><p style="margin:0;font-size:14px;font-weight:600;color:#111827;">' +
    escapeHtml(title) +
    '</p><p style="margin:2px 0 0;font-size:14px;line-height:1.5;color:#4b5563;">' +
    escapeHtml(body) +
    '</p></td></tr>',
).join('');

/** E-mail de bienvenue, envoye une fois l'adresse confirmee. */
export function buildWelcomeOnboardingEmail(data: WelcomeOnboardingEmailData): EmailContent {
  const name = data.restaurantName?.trim();
  const safeName = name ? escapeHtml(name) : '';
  const intro = name
    ? `Votre compte est actif. <strong style="color:#111827;">${safeName}</strong> a 14 jours pour tout essayer, toutes les fonctions comprises.`
    : 'Votre compte est actif. Vous avez 14 jours pour tout essayer, toutes les fonctions comprises.';

  const html = wrap(
    'Votre compte est actif. Voici comment bien démarrer.',
    card(
      `<p style="margin:0 0 12px;font-size:22px;font-weight:600;line-height:1.3;color:#111827;">Bienvenue sur ATTABL</p>
          <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#4b5563;">${intro}</p>
          <p style="margin:0 0 16px;font-size:13px;font-weight:600;letter-spacing:0.02em;color:#6b7280;">Pour bien démarrer</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${FIRST_STEPS_HTML}</table>
          ${cta(data.dashboardUrl, 'Ouvrir mon tableau de bord')}
          <p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #f3f4f6;font-size:13px;line-height:1.6;color:#6b7280;">Une question ? Écrivez-nous à <a href="mailto:${SUPPORT_EMAIL}" style="color:#111827;">${SUPPORT_EMAIL}</a>. Une personne de l'équipe vous répond.</p>`,
    ),
  );

  const stepsText = FIRST_STEPS.map((s, i) => `${i + 1}. ${s.title} : ${s.body}`).join('\n');
  const introText = name
    ? `Votre compte est actif. ${name} a 14 jours pour tout essayer, toutes les fonctions comprises.`
    : 'Votre compte est actif. Vous avez 14 jours pour tout essayer, toutes les fonctions comprises.';
  const text = `Bienvenue sur ATTABL\n\n${introText}\n\nPour bien démarrer :\n${stepsText}\n\nOuvrir mon tableau de bord : ${data.dashboardUrl}\n\nUne question ? Écrivez-nous à ${SUPPORT_EMAIL}.\n\n${FOOTER}`;

  return {
    subject: name ? `Bienvenue sur ATTABL, ${name}` : 'Bienvenue sur ATTABL',
    html,
    text,
  };
}

export function buildPasswordResetEmail(data: PasswordResetEmailData): EmailContent {
  const rawUrl = escapeHtml(data.resetUrl);

  const html = wrap(
    'Réinitialiser votre mot de passe ATTABL.',
    card(
      `<p style="margin:0 0 8px;font-size:20px;font-weight:600;color:#111827;">Réinitialiser votre mot de passe</p>
          <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#4b5563;">Vous avez demandé à réinitialiser votre mot de passe. Cliquez ci-dessous pour en choisir un nouveau.</p>
          ${cta(data.resetUrl, 'Choisir un nouveau mot de passe')}
          <p style="margin:16px 0 0;font-size:12px;color:#6b7280;">Ce lien expire dans 1 heure. Si vous n'avez pas fait cette demande, ignorez cet e-mail.</p>
          <p style="margin:12px 0 0;font-size:11px;color:#6b7280;word-break:break-all;">Lien : ${rawUrl}</p>`,
    ),
  );

  const text = `Réinitialiser votre mot de passe\n\nCliquez sur le lien ci-dessous :\n${data.resetUrl}\n\nCe lien expire dans 1 heure.\n\n${FOOTER}`;

  return { subject: 'Réinitialiser votre mot de passe', html, text };
}

export function buildEmailChangeEmail(data: EmailChangeEmailData): EmailContent {
  const rawUrl = escapeHtml(data.confirmUrl);

  const html = wrap(
    'Confirmez votre nouvelle adresse ATTABL.',
    card(
      `<p style="margin:0 0 8px;font-size:20px;font-weight:600;color:#111827;">Confirmez votre nouvelle adresse</p>
          <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#4b5563;">Un administrateur de votre restaurant a demandé que cette adresse devienne celle de votre compte ATTABL. Elle ne change qu'après votre confirmation.</p>
          ${cta(data.confirmUrl, 'Confirmer cette adresse')}
          <p style="margin:16px 0 0;font-size:12px;color:#6b7280;">Ce lien expire dans 24 heures. Si vous n'attendiez pas ce message, ignorez-le: rien ne change.</p>
          <p style="margin:12px 0 0;font-size:11px;color:#6b7280;word-break:break-all;">Lien : ${rawUrl}</p>`,
    ),
  );

  const text = `Confirmez votre nouvelle adresse\n\nUn administrateur de votre restaurant a demandé que cette adresse devienne celle de votre compte ATTABL. Elle ne change qu'après votre confirmation :\n${data.confirmUrl}\n\nCe lien expire dans 24 heures. Si vous n'attendiez pas ce message, ignorez-le.\n\n${FOOTER}`;

  return { subject: 'Confirmez votre nouvelle adresse', html, text };
}

export function buildEmailChangeApprovalEmail(data: EmailChangeApprovalEmailData): EmailContent {
  const rawUrl = escapeHtml(data.approveUrl);
  const safeNew = escapeHtml(data.newEmail);

  const html = wrap(
    "Un changement d'adresse est demandé pour votre compte ATTABL.",
    card(
      `<p style="margin:0 0 8px;font-size:20px;font-weight:600;color:#111827;">Changement d'adresse demandé</p>
          <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#4b5563;">Un administrateur de votre restaurant demande que l'adresse de votre compte ATTABL devienne <strong style="color:#111827;">${safeNew}</strong>. Rien ne change sans votre accord.</p>
          ${cta(data.approveUrl, 'Autoriser ce changement')}
          <p style="margin:16px 0 0;font-size:12px;color:#6b7280;">Ce lien expire dans 24 heures. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message et contactez votre responsable : rien ne change.</p>
          <p style="margin:12px 0 0;font-size:11px;color:#6b7280;word-break:break-all;">Lien : ${rawUrl}</p>`,
    ),
  );

  const text = `Changement d'adresse demandé\n\nUn administrateur de votre restaurant demande que l'adresse de votre compte ATTABL devienne ${data.newEmail}. Rien ne change sans votre accord :\n${data.approveUrl}\n\nCe lien expire dans 24 heures. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message et contactez votre responsable.\n\n${FOOTER}`;

  return { subject: "Autorisez le changement d'adresse de votre compte", html, text };
}

export function buildAccountExistsEmail(data: AccountExistsEmailData): EmailContent {
  const safeForgot = escapeHtml(data.forgotPasswordUrl);

  const html = wrap(
    'Vous avez déjà un compte ATTABL.',
    card(
      `<p style="margin:0 0 8px;font-size:20px;font-weight:600;color:#111827;">Vous avez déjà un compte</p>
          <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#4b5563;">Quelqu'un a essayé de créer un compte ATTABL avec votre adresse. Elle en a déjà un : connectez-vous.</p>
          ${cta(data.loginUrl, 'Me connecter')}
          <p style="margin:16px 0 0;font-size:12px;color:#6b7280;">Mot de passe oublié ? Réinitialisez-le ici : ${safeForgot}</p>
          <p style="margin:12px 0 0;font-size:12px;color:#6b7280;">Si ce n'était pas vous, ignorez ce message.</p>`,
    ),
  );

  const text = `Vous avez déjà un compte\n\nQuelqu'un a essayé de créer un compte ATTABL avec votre adresse. Elle en a déjà un.\n\nConnexion : ${data.loginUrl}\nMot de passe oublié : ${data.forgotPasswordUrl}\n\nSi ce n'était pas vous, ignorez ce message.\n\n${FOOTER}`;

  return { subject: 'Vous avez déjà un compte ATTABL', html, text };
}

/**
 * Contre-audit 2 (lot B2b-3b): l'inscription a ete refusee par la politique de
 * mot de passe de Supabase. Le formulaire repond comme pour un compte cree (pas
 * d'oracle d'adresses): c'est ce courriel qui dit a la personne quoi changer.
 */
export function buildSignupPasswordRejectedEmail(
  data: SignupPasswordRejectedEmailData,
): EmailContent {
  const html = wrap(
    'Votre mot de passe a été refusé. Choisissez-en un plus solide.',
    card(
      `<p style="margin:0 0 8px;font-size:20px;font-weight:600;color:#111827;">Choisissez un mot de passe plus solide</p>
          <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#4b5563;">Quelqu'un a essayé de créer un compte ATTABL avec votre adresse. Le mot de passe choisi a été refusé : il est trop simple, trop long (plus de 72 caractères), ou il circule déjà dans des fuites de données connues.</p>
          <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#4b5563;">Aucun compte n'a été créé. Recommencez avec un mot de passe d'au moins 12 caractères, avec une majuscule, une minuscule, un chiffre et un symbole.</p>
          ${cta(data.signupUrl, 'Recommencer mon inscription')}
          <p style="margin:16px 0 0;font-size:12px;color:#6b7280;">Si ce n'était pas vous, ignorez ce message : rien n'a changé.</p>`,
    ),
  );

  const text = `Choisissez un mot de passe plus solide\n\nQuelqu'un a essayé de créer un compte ATTABL avec votre adresse. Le mot de passe choisi a été refusé : il est trop simple, trop long (plus de 72 caractères), ou il circule déjà dans des fuites de données connues.\n\nAucun compte n'a été créé. Recommencez avec un mot de passe d'au moins 12 caractères, avec une majuscule, une minuscule, un chiffre et un symbole :\n${data.signupUrl}\n\nSi ce n'était pas vous, ignorez ce message : rien n'a changé.\n\n${FOOTER}`;

  return { subject: 'Choisissez un mot de passe plus solide', html, text };
}

/**
 * Contre-audit 4: un refus de l'inscription cote Auth qui ne vient ni de
 * l'adresse ni du mot de passe (panne passagere, par exemple). Meme reponse
 * neutre que les autres refus; ce courriel dit simplement de recommencer.
 */
export function buildSignupFailedEmail(data: SignupFailedEmailData): EmailContent {
  const html = wrap(
    "Votre inscription n'a pas abouti. Recommencez dans quelques minutes.",
    card(
      `<p style="margin:0 0 8px;font-size:20px;font-weight:600;color:#111827;">Votre inscription n'a pas abouti</p>
          <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#4b5563;">Quelqu'un a essayé de créer un compte ATTABL avec votre adresse, mais nous n'avons pas pu aller au bout. Votre compte n'a pas pu être finalisé. Recommencez dans quelques minutes.</p>
          ${cta(data.signupUrl, 'Recommencer mon inscription')}
          <p style="margin:16px 0 0;font-size:12px;color:#6b7280;">Si ce n'était pas vous, ignorez ce message : rien n'a changé.</p>`,
    ),
  );

  const text = `Votre inscription n'a pas abouti\n\nQuelqu'un a essayé de créer un compte ATTABL avec votre adresse, mais nous n'avons pas pu aller au bout. Votre compte n'a pas pu être finalisé. Recommencez dans quelques minutes :\n${data.signupUrl}\n\nSi ce n'était pas vous, ignorez ce message : rien n'a changé.\n\n${FOOTER}`;

  return { subject: "Votre inscription n'a pas abouti", html, text };
}

/**
 * Activation d'un client cree par la console super admin. Le lien porte le
 * jeton dans le fragment `#t=`; il marche 7 jours et une seule fois.
 */
export function buildClientActivationEmail(data: ClientActivationEmailData): EmailContent {
  const name = data.restaurantName.trim();
  const safeName = escapeHtml(name);
  const rawUrl = escapeHtml(data.activationUrl);

  const html = wrap(
    `Votre restaurant ${name} vous attend sur ATTABL.`,
    card(
      `<p style="margin:0 0 12px;font-size:22px;font-weight:600;line-height:1.3;color:#111827;">Votre restaurant vous attend</p>
          <p style="margin:0;font-size:15px;line-height:1.6;color:#4b5563;">L'équipe ATTABL a préparé votre espace pour <strong style="color:#111827;">${safeName}</strong>. Il ne manque que votre mot de passe. Vous le choisissez vous-même, personne d'autre ne le connaît.</p>
          ${cta(data.activationUrl, 'Choisir mon mot de passe')}
          <p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#6b7280;">Ce lien marche 7 jours. Il est à usage unique. Vous n'attendiez pas ce message ? Ignorez-le.</p>
          <p style="margin:16px 0 0;padding-top:16px;border-top:1px solid #f3f4f6;font-size:12px;line-height:1.6;color:#6b7280;word-break:break-all;">Le bouton ne fonctionne pas ? Copiez ce lien dans votre navigateur :<br />${rawUrl}</p>`,
    ),
  );

  const text = `Votre restaurant vous attend\n\nL'équipe ATTABL a préparé votre espace pour ${name}. Il ne manque que votre mot de passe. Vous le choisissez vous-même, personne d'autre ne le connaît.\n\nChoisir mon mot de passe : ${data.activationUrl}\n\nCe lien marche 7 jours. Il est à usage unique. Vous n'attendiez pas ce message ? Ignorez-le.\n\n${FOOTER}`;

  return { subject: `Votre restaurant ${name} vous attend sur ATTABL`, html, text };
}

/**
 * Libelle francais d'un poste : lu dans `users.role<Poste>` des messages, la
 * source unique des noms de postes (l'écran Equipe et l'ecran des droits
 * lisent les memes cles). Les e-mails partent en francais.
 */
const USERS_FR: Record<string, unknown> = frMessages.users;
export function posteLabelFr(poste: string): string {
  const label = (POSTE_CODES as readonly string[]).includes(poste)
    ? USERS_FR[posteLabelKey(poste as Poste)]
    : undefined;
  return typeof label === 'string' ? label : poste;
}

export function buildTeamInvitationEmail(data: TeamInvitationEmailData): EmailContent {
  // Tous les postes de l'invitation (cumul), dans l'ordre recu.
  const posteLabel = data.postes.map(posteLabelFr).join(', ');
  const safeName = escapeHtml(data.restaurantName);
  const safePostes = escapeHtml(posteLabel);

  const html = wrap(
    `${data.restaurantName} vous invite à rejoindre son équipe.`,
    card(
      `<p style="margin:0 0 8px;font-size:20px;font-weight:600;color:#111827;">Vous avez été invité</p>
          <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#4b5563;"><strong style="color:#111827;">${safeName}</strong> vous invite à rejoindre son équipe en tant que <strong style="color:#111827;">${safePostes}</strong>.</p>
          ${cta(data.inviteUrl, "Accepter l'invitation")}
          <p style="margin:16px 0 0;font-size:12px;color:#6b7280;">Cette invitation est valide pendant 24 heures.</p>`,
    ),
  );

  const text = `Invitation - ${data.restaurantName}\n\n${data.restaurantName} vous invite en tant que ${posteLabel}.\n\nAcceptez ici : ${data.inviteUrl}\n\nValide 24 heures.\n\n${FOOTER}`;

  return { subject: `Invitation : rejoignez ${data.restaurantName} sur ATTABL`, html, text };
}

export function buildLowStockAlertEmail(data: LowStockAlertEmailData): EmailContent {
  const safeName = escapeHtml(data.restaurantName);
  const count = data.items.length;

  const rows = data.items
    .map(
      (item) =>
        `<tr><td style="padding:8px 12px;border-bottom:1px solid #f3f4f6;font-size:14px;color:#4b5563;">${escapeHtml(item.name)}</td><td style="padding:8px 12px;border-bottom:1px solid #f3f4f6;text-align:center;font-size:14px;color:${item.currentStock === 0 ? '#dc2626' : '#ca8a04'};font-weight:600;">${item.currentStock}</td><td style="padding:8px 12px;border-bottom:1px solid #f3f4f6;text-align:center;font-size:14px;color:#6b7280;">${item.threshold}</td></tr>`,
    )
    .join('');

  const sh = (t: string) =>
    `<th style="padding:8px 12px;text-align:center;font-size:12px;font-weight:600;color:#6b7280;">${t}</th>`;
  const html = wrap(
    `${count} article(s) sous le seuil de stock.`,
    card(
      `<p style="margin:0 0 4px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;color:#6b7280;">${safeName}</p>
        <p style="margin:0 0 16px;font-size:20px;font-weight:600;color:#111827;">Alerte stock</p>
        <p style="margin:0 0 20px;font-size:15px;color:#4b5563;">${count} article(s) ${count > 1 ? 'nécessitent' : 'nécessite'} votre attention.</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e5e7eb;border-radius:6px;">
        <thead><tr style="background:#f9fafb;"><th style="padding:8px 12px;text-align:left;font-size:12px;font-weight:600;color:#6b7280;">Article</th>${sh('Stock')}${sh('Seuil')}</tr></thead>
        <tbody>${rows}</tbody></table>${cta(data.dashboardUrl, "Voir l'inventaire")}`,
    ),
  );

  const itemsText = data.items
    .map((i) => `- ${i.name}: ${i.currentStock} (seuil: ${i.threshold})`)
    .join('\n');
  const text = `Alerte stock - ${data.restaurantName}\n\n${itemsText}\n\nVoir l'inventaire : ${data.dashboardUrl}\n\n${FOOTER}`;

  return { subject: `Alerte stock : ${count} article(s) - ${data.restaurantName}`, html, text };
}

export function buildFirstOrderTriggerEmail(data: MarketingEmailData): EmailContent {
  const safeName = escapeHtml(data.restaurantName);
  const html = wrap(
    'Bravo pour votre première commande ! Découvrez 3 fonctionnalités Pro.',
    card(
      `<p style="margin:0 0 4px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;color:#6b7280;">${safeName}</p>
          <p style="margin:0 0 16px;font-size:20px;font-weight:600;color:#111827;">Bravo ! Première commande reçue.</p>
          <p style="margin:0 0 16px;font-size:15px;color:#4b5563;">Votre menu digital fonctionne. Voici 3 fonctionnalités Pro qui changeront votre quotidien :</p>
          <p style="margin:0 0 8px;font-size:14px;color:#111827;"><strong>1. Écran cuisine</strong> - Les commandes arrivent directement à la cuisine. Fini les tickets papier.</p>
          <p style="margin:0 0 8px;font-size:14px;color:#111827;"><strong>2. Suivi des stocks</strong> - Votre stock se met à jour automatiquement après chaque commande.</p>
          <p style="margin:0 0 20px;font-size:14px;color:#111827;"><strong>3. Stats avancées</strong> - Voyez quels articles se vendent, à quelle heure, pour combien.</p>
          ${cta(data.dashboardUrl, 'Voir mon tableau de bord')}`,
    ) + unsubscribeFooter(data.unsubscribe.pageUrl),
  );
  const text = `Bravo ${data.restaurantName} !\n\nPremière commande reçue. Voici 3 fonctionnalités Pro pour aller plus loin :\n1. Écran cuisine\n2. Suivi des stocks automatique\n3. Stats avancées\n\n${data.dashboardUrl}\n\n${unsubscribeFooterText(data.unsubscribe.pageUrl)}\n${FOOTER}`;
  return { subject: `Bravo ${data.restaurantName} - Première commande !`, html, text };
}

export function buildTenthOrderTriggerEmail(data: MarketingEmailData): EmailContent {
  const safeName = escapeHtml(data.restaurantName);
  const html = wrap(
    "10 commandes ! L'écran cuisine vous ferait gagner 30 secondes par commande.",
    card(
      `<p style="margin:0 0 4px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;color:#6b7280;">${safeName}</p>
          <p style="margin:0 0 16px;font-size:20px;font-weight:600;color:#111827;">10 commandes. Vous avez la cadence.</p>
          <p style="margin:0 0 16px;font-size:15px;color:#4b5563;">À ce rythme, l'écran cuisine vous ferait gagner 30 secondes par commande. Sur 10 commandes par jour, c'est 5 minutes récupérées. Par jour. Tous les jours.</p>
          <p style="margin:0 0 20px;font-size:15px;color:#4b5563;">Les commandes arrivent directement sur l'écran cuisine. Vos cuisiniers ne lisent plus les tickets papier. Moins d'erreurs, service plus rapide.</p>
          ${cta(data.dashboardUrl, 'Decouvrir le KDS')}`,
    ) + unsubscribeFooter(data.unsubscribe.pageUrl),
  );
  const text = `${data.restaurantName} - 10 commandes !\n\nL'écran cuisine vous ferait gagner 30 secondes par commande. Découvrez-le : ${data.dashboardUrl}\n\n${unsubscribeFooterText(data.unsubscribe.pageUrl)}\n${FOOTER}`;
  return {
    subject: `${data.restaurantName} - L'écran cuisine peut vous faire gagner 30s/commande`,
    html,
    text,
  };
}

export function buildTrialIdleEmail(data: MarketingEmailData): EmailContent {
  const safeName = escapeHtml(data.restaurantName);
  const html = wrap(
    'Votre essai gratuit est actif. On est là si vous avez besoin.',
    card(
      `<p style="margin:0 0 4px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;color:#6b7280;">${safeName}</p>
          <p style="margin:0 0 16px;font-size:20px;font-weight:600;color:#111827;">On est là si vous avez besoin.</p>
          <p style="margin:0 0 16px;font-size:15px;color:#4b5563;">Votre essai gratuit est actif. Si quelque chose bloque - la configuration, les menus, les QR codes - répondez directement à cet e-mail. On répond vite.</p>
          <p style="margin:0 0 20px;font-size:15px;color:#4b5563;">Sinon, votre tableau de bord vous attend.</p>
          ${cta(data.dashboardUrl, 'Reprendre ou poser une question')}`,
    ) + unsubscribeFooter(data.unsubscribe.pageUrl),
  );
  const text = `${data.restaurantName} - On est là si vous avez besoin.\n\nVotre essai est actif. Une question ? Répondez directement à cet e-mail.\n\n${data.dashboardUrl}\n\n${unsubscribeFooterText(data.unsubscribe.pageUrl)}\n${FOOTER}`;
  return { subject: `${data.restaurantName} - On peut vous aider ?`, html, text };
}

export function buildTrialEndReminderEmail(data: TrialEndReminderEmailData): EmailContent {
  const safeName = escapeHtml(data.restaurantName);
  const title =
    data.daysLeft <= 1
      ? 'Votre essai gratuit se termine demain.'
      : `Votre essai gratuit se termine dans ${data.daysLeft} jours.`;
  const subject = `${data.restaurantName} - ${title}`;
  const html = wrap(
    'À la fin des 14 jours, vous payez par carte bancaire (mobile money : bientôt).',
    card(
      `<p style="margin:0 0 4px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;color:#6b7280;">${safeName}</p>
          <p style="margin:0 0 16px;font-size:20px;font-weight:600;color:#111827;">${escapeHtml(title)}</p>
          <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#4b5563;">À la fin des 14 jours, vous payez par carte bancaire (mobile money : bientôt). Choisissez votre offre maintenant : vos commandes continuent sans coupure.</p>
          <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#4b5563;">Sans offre, les commandes s'arrêtent. Votre menu et vos données restent intacts : vous repartez des que vous payez.</p>
          ${cta(data.subscriptionUrl, 'Choisir mon plan')}`,
    ),
  );
  const text = `${data.restaurantName} - ${title}\n\nÀ la fin des 14 jours, vous payez par carte bancaire (mobile money : bientôt). Choisissez votre offre maintenant : vos commandes continuent sans coupure.\n\nSans offre, les commandes s'arrêtent. Votre menu et vos données restent intacts : vous repartez des que vous payez.\n\n${data.subscriptionUrl}\n\n${FOOTER}`;
  return { subject, html, text };
}
