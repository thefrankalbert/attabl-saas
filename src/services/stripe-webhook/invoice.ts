import type Stripe from 'stripe';
import { logger } from '@/lib/logger';
import {
  FREEZE_REASONS,
  FREEZE_REASON_COLUMN,
  isMissingFreezeReasonColumnError,
  updateTolerantToMissingFreezeReason,
} from '@/lib/billing/freeze-reason';
import { ServiceError } from '../errors';
import type { StripeWebhookDeps } from './deps';
import { isActiveUnlessLocked, isHealthySubscriptionStatus } from './status';
import { abonnementDeLaFacture, abonnementEnRegle } from './etat-stripe';
import { journaliserTenantIntrouvable } from './tenant-introuvable';

/**
 * Les evenements de FACTURE: l'impaye, l'action de paiement requise, et la
 * facture encaissee - le seul evenement de ce webhook qui prouve un paiement.
 */

/**
 * Intrusion M-02, cote factures: la facture regle-t-elle un AUTRE abonnement
 * que celui du restaurant ? Meme regle que pour les evenements d'abonnement
 * (voir subscription.ts): l'impaye d'un abonnement en double ne doit pas
 * mettre en impaye un restaurant qui paie le sien, et sa facture payee ne doit
 * pas lever l'impaye du courant. Sans identifiant des deux cotes, on ne peut
 * rien affirmer: l'evenement est traite comme avant.
 */
function factureDUnAutreAbonnement(
  tenant: { stripe_subscription_id?: string | null },
  invoice: Stripe.Invoice,
): boolean {
  const abonnement = abonnementDeLaFacture(invoice);
  return (
    Boolean(abonnement) &&
    Boolean(tenant.stripe_subscription_id) &&
    tenant.stripe_subscription_id !== abonnement
  );
}

export async function handleInvoicePaymentFailed(
  { supabase, stripe }: StripeWebhookDeps,
  invoice: Stripe.Invoice,
): Promise<void> {
  const customerId = invoice.customer as string;

  // La facture d'un CHANGEMENT DE FORMULE refuse n'est pas un impaye. Depuis
  // M-03 la difference est facturee tout de suite: si la carte est refusee,
  // Stripe garde l'abonnement `active` a l'ancien prix et n'applique pas le
  // changement. Ecrire `past_due` ici mettait en impaye, puis faisait geler
  // par le cron, un restaurant dont la periode en cours est payee. Mesure
  // contre Stripe en mode test: `billing_reason = subscription_update`,
  // abonnement `active`.
  //
  // On ne se fie pas a la raison seule: un changement fait HORS de notre route
  // (portail de facturation, tableau de bord) peut appliquer la formule et
  // laisser un vrai impaye. L'echec n'est donc tu que si Stripe confirme que
  // l'abonnement est en regle; sinon il est traite comme tout impaye.
  if (invoice.billing_reason === 'subscription_update') {
    const abonnementId = abonnementDeLaFacture(invoice);
    let abonnement: Stripe.Subscription | null = null;
    if (abonnementId) {
      try {
        abonnement = await stripe.subscriptions.retrieve(abonnementId);
      } catch (err) {
        const introuvable =
          typeof err === 'object' &&
          err !== null &&
          (err as { code?: string }).code === 'resource_missing';
        // Introuvable est permanent: rejouer trois jours n'y changerait rien.
        // L'echec suit alors le chemin ordinaire, que la garde M-02 filtre.
        if (!introuvable) {
          logger.error('invoice.payment_failed: abonnement illisible, événement à rejouer', err, {
            customerId,
            invoiceId: invoice.id,
          });
          throw new ServiceError('Subscription unreadable', 'INTERNAL');
        }
      }
    }

    if (abonnement && (abonnement.status === 'active' || abonnement.status === 'trialing')) {
      // Filet: la route annule deja cette facture. Si elle n'a pas pu, on le
      // refait ici pour qu'elle ne soit ni relancee, ni payee plus tard sans
      // que le changement soit applique.
      if (abonnement.pending_update && invoice.id) {
        try {
          await stripe.invoices.voidInvoice(invoice.id);
        } catch (err) {
          // Deja annulee par la route: c'est le cas normal.
          logger.info('invoice.payment_failed: facture de changement déjà traitée', {
            invoiceId: invoice.id,
            raison: err instanceof Error ? err.message : String(err),
          });
        }
      }
      logger.info('invoice.payment_failed ignore: changement de formule, abonnement en regle', {
        customerId,
        invoiceId: invoice.id,
      });
      return;
    }
  }

  // Marquer comme "past_due"
  const { data: tenant, error: tenantPaymentError } = await supabase
    .from('tenants')
    // CTR7-1: ce gestionnaire ecrit `is_active: true` ('past_due' est
    // entitlant). Il ne figurait dans AUCUNE liste d'ecrivains de
    // `is_active`, et un impaye sur un tenant suspendu encore `active`
    // chez Stripe rallumait donc l'acces - un ECHEC de paiement rendait
    // le service. Les verrous humains sont lus ici aussi.
    .select('id, subscription_status, stripe_subscription_id, suspended_at, deleted_at')
    .eq('stripe_customer_id', customerId)
    .single();

  if (tenantPaymentError || !tenant) {
    journaliserTenantIntrouvable(
      'Payment failed: tenant not found',
      { customerId },
      tenantPaymentError,
    );
    return;
  }

  if (factureDUnAutreAbonnement(tenant, invoice)) {
    logger.warn("invoice.payment_failed ignore: facture d'un autre abonnement", {
      tenantId: tenant.id,
      invoiceId: invoice.id,
    });
    return;
  }

  // ACT-19: n'appliquer 'past_due' QUE depuis un statut SAIN - la regle
  // commune a ce gestionnaire et a customer.subscription.updated, portee
  // par isEntitlingWithoutPayment / isHealthySubscriptionStatus.
  //
  // La garde ne testait que 'past_due' (idempotence). Or 'past_due' est
  // ENTITLANT (voir isSubscriptionUsable): l'écrire sur un tenant 'frozen',
  // 'cancelled' ou 'paused' faisait d'un IMPAYE un ticket de reouverture
  // d'acces - un litige, une resiliation ou un essai expire etaient effaces
  // par l'echec de paiement suivant.
  if (!isHealthySubscriptionStatus(tenant.subscription_status)) {
    logger.info('invoice.payment_failed: statut non sain, aucune écriture', {
      tenantId: tenant.id,
      currentStatus: tenant.subscription_status,
    });
    return;
  }

  const { error: updateError } = await updateTolerantToMissingFreezeReason(
    {
      subscription_status: 'past_due',
      // Ce gestionnaire etait le SEUL a ne pas reecrire is_active: il
      // laissait un statut entitlant avec une vitrine eteinte, l'etat
      // exact qui a deja casse des clients payants (voir isActiveForStatus).
      is_active: isActiveUnlessLocked('past_due', tenant),
      // On arrive forcement d'un statut sain: c'est donc la PREMIERE
      // transition vers l'impaye. Sans cette date, le cron de gel ne peut
      // pas borner l'impaye et le tenant garde son plan sans limite.
      past_due_since: new Date().toISOString(),
      // `past_due` n'est pas un gel: la cause s'efface. C'est cet
      // effacement systematique qui garantit qu'aucun gel futur ne
      // heritera d'une cause posee par un gel precedent.
      freeze_reason: null,
    },
    (payload) => supabase.from('tenants').update(payload).eq('id', tenant.id),
    { tenantId: tenant.id, handler: 'invoice.payment_failed' },
  );

  if (updateError) {
    logger.error('DB update failed for invoice.payment_failed', updateError, {
      tenantId: tenant.id,
    });
    // La route retire la ligne d'idempotence pour que Stripe retraite.
    throw new ServiceError('DB update failed', 'INTERNAL');
  }

  logger.warn('Payment failed for tenant', { tenantId: tenant.id });
}

/** 3D Secure or other payment action required: rien a ecrire, on trace. */
export function handleInvoicePaymentActionRequired(invoice: Stripe.Invoice): void {
  logger.info('Payment action required', {
    customerId: invoice.customer as string,
    invoiceId: invoice.id,
    hostedInvoiceUrl: invoice.hosted_invoice_url,
  });
}

/**
 * F10: filet idempotent. Si un customer.subscription.updated se perd, une
 * facture payee suffit a prouver que l'abonnement est sain - sans elle, un
 * tenant pouvait rester en past_due alors qu'il avait paye.
 */
/** 9999-12-31: au-dela, `new Date(...).toISOString()` leve une RangeError. */
const MAX_DATE_SECONDS = 253402300800;

export async function handleInvoicePaid(
  { supabase, stripe }: StripeWebhookDeps,
  invoice: Stripe.Invoice,
): Promise<void> {
  const customerId = invoice.customer as string;

  // L'etat de l'abonnement chez Stripe, relu au plus une fois par evenement.
  let enRegle: boolean | null = null;
  const abonnementEstEnRegle = async (): Promise<boolean> => {
    if (enRegle === null) enRegle = await abonnementEnRegle(stripe, invoice, customerId);
    return enRegle;
  };

  // Audit X8: une facture payee ne prouve pas que l'abonnement est sorti de
  // l'impayé. Une VIEILLE facture réglée alors qu'une plus recente reste
  // impayee, ou un `invoice.paid` arrive apres le `customer.subscription.updated`
  // qui a mis l'abonnement en impaye, remettait `active` et effacait
  // `past_due_since` (donc le compteur de grace de 15 jours). L'impaye n'est
  // donc leve que si Stripe dit l'abonnement `active` ou `trialing` - meme
  // relecture que pour le gel pour remboursement (audit B94).
  // Une facture sans abonnement ne peut pas etre relue: le filet F10 s'applique
  // comme avant.
  let leverImpaye = true;

  // Lecture prealable, pour la garde M-02 et pour savoir s'il y a un impaye a
  // lever. Une lecture en echec ne bloque pas le filet: Stripe est alors relu.
  if (abonnementDeLaFacture(invoice)) {
    const { data: courant, error: lectureError } = await supabase
      .from('tenants')
      .select('id, stripe_subscription_id, subscription_status')
      .eq('stripe_customer_id', customerId)
      .maybeSingle();
    if (courant && factureDUnAutreAbonnement(courant, invoice)) {
      logger.warn("invoice.paid ignore: facture d'un autre abonnement", {
        tenantId: courant.id,
        invoiceId: invoice.id,
      });
      return;
    }
    // Stripe n'est relu que s'il y a (peut-etre) un impaye a lever: l'ecriture
    // ci-dessous est filtree sur `past_due`, un autre statut ne change rien.
    if (!courant || courant.subscription_status === 'past_due') {
      leverImpaye = await abonnementEstEnRegle();
      if (!leverImpaye) {
        // Sans restaurant pour ce client (abonnement de test, restaurant
        // supprime), il n'y a aucun impaye a maintenir: simple trace. Avec un
        // restaurant en impaye, ou une lecture en echec (on ne sait pas s'il
        // existe), c'est un vrai suivi: avertissement.
        const contexte = { customerId, invoiceId: invoice.id };
        const message = 'invoice.paid: abonnement pas en règle chez Stripe, impayé maintenu';
        if (courant || lectureError) logger.warn(message, contexte);
        else logger.info(message, contexte);
      }
    }
  }

  const { error: paidError } = !leverImpaye
    ? { error: null }
    : await updateTolerantToMissingFreezeReason(
        {
          subscription_status: 'active',
          past_due_since: null,
          is_active: true,
          // Sortie d'impaye: aucune cause de gel ne doit survivre.
          freeze_reason: null,
        },
        (payload) =>
          supabase
            .from('tenants')
            .update(payload)
            .eq('stripe_customer_id', customerId)
            // 'frozen' est volontairement EXCLU: un gel pour litige
            // (chargeback) ne doit pas etre leve par la facture du mois
            // suivant. Seul un impaye regularise se recupere ici; un litige se
            // resout par dispute.closed.
            .eq('subscription_status', 'past_due')
            // CTR7-1: ce gestionnaire n'a aucune lecture prealable (filet
            // idempotent volontairement minimal), donc la garde ne peut etre
            // qu'un filtre d'ecriture. Son payload est EXCLUSIVEMENT un bloc
            // d'acces: rien n'est perdu a ne pas l'appliquer a un tenant que
            // la plateforme a coupe. Une facture payee ne leve pas une
            // suspension - seul `unsuspendTenant` le fait.
            .is('suspended_at', null)
            .is('deleted_at', null),
        { customerId, handler: 'invoice.paid' },
      );

  if (paidError) {
    logger.error('invoice.paid recovery failed', paidError);
    // La route retire la ligne d'idempotence pour que Stripe retraite.
    throw new ServiceError('DB update failed', 'INTERNAL');
  }

  // PREUVE D'ARGENT NEUF. Une facture peut être marquée payée sans qu'un franc
  // soit rentre: facture a 0 (coupon 100 %, essai). Lever le gel pour
  // remboursement la-dessus rendrait l'acces gratuitement.
  //
  // REJEU D'UN ANCIEN `invoice.paid`. L'idempotence de la route ne bloque que
  // le rejeu d'un evenement DEJA ABOUTI: un ancien paiement dont le premier
  // traitement a echoue est rejoue par Stripe (c'est voulu). Arrive APRES un
  // `charge.refunded`, il levait ce gel sans argent neuf. Le gel est donc
  // horodate (`refund_frozen_at`), et seule une facture payee APRES lui le
  // leve. Sans date de paiement, on prend la date de creation de la facture,
  // plus ancienne: dans le doute, le gel reste.
  // Aucune date lisible: on ne sait pas si le paiement precede le gel, on ne le
  // leve pas.
  // Bornee a l'intervalle representable par une date (sinon toISOString leve
  // et la route repondrait 500 a chaque rejeu).
  const payeeLeSecondes = invoice.status_transitions?.paid_at ?? invoice.created;
  const payeeLe =
    Number.isFinite(payeeLeSecondes) && payeeLeSecondes > 0 && payeeLeSecondes < MAX_DATE_SECONDS
      ? new Date(payeeLeSecondes * 1000).toISOString()
      : null;
  //
  // RESIDU ASSUME, ecrit pour ne pas etre decouvert plus tard: une facture
  // reglee depuis le SOLDE du client porte un `amount_paid` positif. Ce cas
  // suppose qu'ATTABL ait elle-meme accorde ce credit - une decision humaine -
  // et il n'est pas ferme ici.
  const argentNeuf = (invoice.amount_paid ?? 0) > 0;

  // Audit B94: un gel pour remboursement n'est leve que si l'abonnement est
  // encore en regle chez Stripe. Sans cette relecture, un restaurant gele dont
  // l'abonnement a ete supprime repassait `active` sur un `invoice.paid`
  // rejoue ou hors ordre. Stripe n'est relu que s'il y a un tel gel a lever.
  let leverGelRemboursement = false;
  if (argentNeuf && payeeLe) {
    const { data: geleRemboursement, error: geleError } = await supabase
      .from('tenants')
      .select('id')
      .eq('stripe_customer_id', customerId)
      .eq('subscription_status', 'frozen')
      .eq(FREEZE_REASON_COLUMN, FREEZE_REASONS.REFUND)
      // Contre-audit D5: le filtre de date de l'ecriture est applique ICI,
      // avant toute relecture Stripe. Un ancien paiement, anterieur au gel,
      // n'a rien a lever: il est consomme sans appel a Stripe.
      .or(`refund_frozen_at.is.null,refund_frozen_at.lt."${payeeLe}"`)
      .maybeSingle();
    if (geleError && !isMissingFreezeReasonColumnError(geleError)) {
      logger.error('invoice.paid: lecture du gel pour remboursement échouée', geleError);
      throw new ServiceError('DB read failed', 'INTERNAL');
    }
    if (geleRemboursement) {
      leverGelRemboursement = await abonnementEstEnRegle();
      if (!leverGelRemboursement) {
        logger.warn('invoice.paid: abonnement plus en règle, gel pour remboursement maintenu', {
          customerId,
          tenantId: geleRemboursement.id,
        });
      }
    }
  }

  // CHEMIN DE SORTIE DU GEL POUR REMBOURSEMENT. Une facture payee est une
  // preuve d'ARGENT NEUF, et c'est la seule chose qui doit lever ce gel:
  // `customer.subscription.updated` ne le leve pas (un remboursement ne change
  // pas le statut Stripe, donc son mot ne prouve rien). Sans cette sortie, un
  // client rembourse puis revenu payer restait gele jusqu'a une nouvelle
  // souscription complete.
  //
  // Ecriture SEPAREE, et volontairement: l'ecriture ci-dessus est bornee a
  // `past_due` pour qu'une facture du mois suivant ne leve pas un gel pour
  // litige. Elargir son filtre aurait relache cette garde. Celle-ci ne cible
  // QUE la cause `refund`.
  const { error: refundError } =
    !argentNeuf || !payeeLe || !leverGelRemboursement
      ? { error: null }
      : await updateTolerantToMissingFreezeReason(
          {
            subscription_status: 'active',
            past_due_since: null,
            is_active: true,
            freeze_reason: null,
            refund_frozen_at: null,
          },
          (payload) =>
            supabase
              .from('tenants')
              .update(payload)
              .eq('stripe_customer_id', customerId)
              .eq('subscription_status', 'frozen')
              .eq(FREEZE_REASON_COLUMN, FREEZE_REASONS.REFUND)
              // Un gel sans date a ete pose par l'ancien code: comportement d'avant.
              // Guillemets: `.` et `:` de l'horodatage sont reserves dans or().
              .or(`refund_frozen_at.is.null,refund_frozen_at.lt."${payeeLe}"`)
              // Un paiement ne leve pas une suspension plateforme (CTR7-1).
              .is('suspended_at', null)
              .is('deleted_at', null),
          { customerId, handler: 'invoice.paid', cause: FREEZE_REASONS.REFUND },
        );

  if (!argentNeuf) {
    logger.info("invoice.paid sans argent neuf: un gel pour remboursement n'est pas leve", {
      customerId,
      amountPaid: invoice.amount_paid ?? 0,
    });
  }

  if (refundError) {
    if (isMissingFreezeReasonColumnError(refundError)) {
      // Colonne absente (fenetre avant migration): aucun gel pour
      // remboursement ne peut exister, il n'y a donc rien a lever. Lever une
      // erreur ici desactiverait le webhook pour TOUS les clients.
      logger.warn('invoice.paid: colonne freeze_reason absente, levee ignoree', { customerId });
    } else {
      logger.error('invoice.paid: levée du gel pour remboursement échouée', refundError);
      throw new ServiceError('DB update failed', 'INTERNAL');
    }
  }

  logger.info('Invoice paid, subscription state reconciled', { customerId });
}
