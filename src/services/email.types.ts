/**
 * Email Service - Shared types.
 *
 * Data shapes and the public EmailService interface consumed by the factory.
 */

import type { UnsubscribeLinks } from '@/lib/email-unsubscribe-token';

export type { UnsubscribeLinks };

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface EmailResult {
  success: boolean;
  error?: string;
  /** Refus sur de Resend apres lequel un nouvel essai a du sens (429, 401, 403): rien n'est parti. Jamais sur coupure, 5xx ni refus definitif. */
  refused?: boolean;
}
export interface WelcomeEmailData {
  confirmationUrl: string;
}
/** Envoye une fois l'adresse confirmee: le compte est actif, l'essai commence. */
export interface WelcomeOnboardingEmailData {
  dashboardUrl: string;
  restaurantName?: string;
}
export interface PasswordResetEmailData {
  resetUrl: string;
}
/** Lien d'activation d'un client cree par la console super admin. */
export interface ClientActivationEmailData {
  restaurantName: string;
  activationUrl: string;
}
export interface AccountExistsEmailData {
  loginUrl: string;
  forgotPasswordUrl: string;
}
/** Inscription refusee par la politique de mot de passe (trop simple, trop long ou pirate). */
export interface SignupPasswordRejectedEmailData {
  signupUrl: string;
}
/** Inscription non aboutie pour une autre raison cote Auth (panne passagere comprise). */
export interface SignupFailedEmailData {
  signupUrl: string;
}
export interface EmailChangeEmailData {
  confirmUrl: string;
}
export interface EmailChangeApprovalEmailData {
  approveUrl: string;
  newEmail: string;
}
export interface TeamInvitationEmailData {
  restaurantName: string;
  /** Postes de l'invitation (un ou plusieurs). */
  postes: readonly string[];
  inviteUrl: string;
}

export interface LowStockAlertEmailData {
  restaurantName: string;
  items: { name: string; currentStock: number; threshold: number }[];
  dashboardUrl: string;
}

/**
 * Relance commerciale: incitation a utiliser ou a payer, non demandee. Les
 * liens de desabonnement y sont OBLIGATOIRES: le type empeche d'en envoyer
 * une sans eux (voir email-unsubscribe-token.ts).
 */
export interface MarketingEmailData {
  restaurantName: string;
  dashboardUrl: string;
  unsubscribe: UnsubscribeLinks;
}

/**
 * Rappel de fin d'essai (J-5, J-2): avis de service, pas une relance
 * commerciale. Il dit quand l'acces s'arrete et comment payer.
 */
export interface TrialEndReminderEmailData {
  restaurantName: string;
  /** Page abonnement du restaurant, ou l'on voit comment payer. */
  subscriptionUrl: string;
  daysLeft: number;
  /** Moyen de paiement ouvert au restaurant (defaut : contacter ATTABL). */
  payWith?: 'card' | 'orange_money';
}

/**
 * Rappel de renouvellement (J-7, J-3, J0). `renewWith` : 'orange_money' quand
 * le restaurant peut payer lui-meme par Orange Money ; 'contact' sinon
 * (periode enregistree a la main par ATTABL, ou devise hors Orange Money) :
 * rappel neutre qui renvoie vers ATTABL, sans consigne de paiement.
 */
export interface RenewalReminderEmailData {
  renewWith: 'orange_money' | 'contact';
  restaurantName: string;
  /** Page abonnement du restaurant, ou l'on paie par Orange Money. */
  subscriptionUrl: string;
  daysLeft: number;
  /** Date de fin de periode, deja formatee (JJ/MM/AAAA). */
  periodEndLabel: string;
  /** Montant en unites entieres (XOF/XAF n'ont pas de decimales). */
  amount: number;
  planLabel: string;
}

/** Alerte interne ATTABL : paiements Orange Money a regarder, telephone muet. */
export interface MobileMoneyAlertEmailData {
  lines: string[];
  consoleUrl: string;
}

/** Resume du matin pour ATTABL : echeances a regarder, par groupe. */
export interface DueSummaryEmailData {
  groups: { title: string; lines: string[] }[];
  consoleUrl: string;
}

/** Alerte de connexion depuis un appareil inconnu (audit Q19). */
export interface NewLoginEmailData {
  /** Date et heure deja formatees, fuseau compris. */
  dateLabel: string;
  methode: 'mot_de_passe' | 'google' | 'autre';
  changePasswordUrl: string;
}

// ---------------------------------------------------------------------------
// Factory contract
// ---------------------------------------------------------------------------

export interface EmailService {
  sendWelcomeEmail(to: string, data: WelcomeEmailData): Promise<EmailResult>;
  sendWelcomeOnboardingEmail(to: string, data: WelcomeOnboardingEmailData): Promise<EmailResult>;
  sendPasswordResetEmail(to: string, data: PasswordResetEmailData): Promise<EmailResult>;
  sendClientActivationEmail(to: string, data: ClientActivationEmailData): Promise<EmailResult>;
  sendEmailChangeEmail(to: string, data: EmailChangeEmailData): Promise<EmailResult>;
  sendEmailChangeApprovalEmail(
    to: string,
    data: EmailChangeApprovalEmailData,
  ): Promise<EmailResult>;
  sendAccountExistsEmail(to: string, data: AccountExistsEmailData): Promise<EmailResult>;
  sendSignupPasswordRejectedEmail(
    to: string,
    data: SignupPasswordRejectedEmailData,
  ): Promise<EmailResult>;
  sendSignupFailedEmail(to: string, data: SignupFailedEmailData): Promise<EmailResult>;
  sendTeamInvitationEmail(to: string, data: TeamInvitationEmailData): Promise<EmailResult>;
  sendLowStockAlertEmail(to: string | string[], data: LowStockAlertEmailData): Promise<EmailResult>;
  // Relances commerciales: lien de desabonnement et en-tetes RFC 8058.
  sendFirstOrderTriggerEmail(to: string, data: MarketingEmailData): Promise<EmailResult>;
  sendTenthOrderTriggerEmail(to: string, data: MarketingEmailData): Promise<EmailResult>;
  sendTrialIdleEmail(to: string, data: MarketingEmailData): Promise<EmailResult>;
  sendTrialEndReminderEmail(to: string, data: TrialEndReminderEmailData): Promise<EmailResult>;
  sendRenewalReminderEmail(to: string, data: RenewalReminderEmailData): Promise<EmailResult>;
  sendMobileMoneyAlertEmail(to: string, data: MobileMoneyAlertEmailData): Promise<EmailResult>;
  sendDueSummaryEmail(to: string, data: DueSummaryEmailData): Promise<EmailResult>;
  sendNewLoginEmail(to: string, data: NewLoginEmailData): Promise<EmailResult>;
}
