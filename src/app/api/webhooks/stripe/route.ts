import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import type Stripe from 'stripe';
import { createAdminClient } from '@/lib/supabase/admin';
import { logger } from '@/lib/logger';
import { getStripe } from '@/lib/stripe/server';
import { ServiceError, serviceErrorToStatus } from '@/services/errors';
import { createStripeWebhookService } from '@/services/stripe-webhook.service';

/**
 * Webhook Stripe - controleur fin.
 *
 * Cette route ne porte QUE ce qu'elle seule peut porter:
 *   1. la verification de signature (c'est la seule preuve que l'appel vient
 *      bien de Stripe: elle ne bouge jamais, et rien ne la precede);
 *   2. l'idempotence (INSERT ON CONFLICT DO NOTHING sur `stripe_events`), plus
 *      le RETRAIT de cette ligne quand une ecriture echoue, pour que le rejeu
 *      de Stripe ne soit pas court-circuite en "deja traite". Si ce retrait
 *      echoue lui aussi, `completed_at` reste NULL et le rejeu suivant retraite
 *      l'evenement (voir STALE_EVENT_MS);
 *   3. l'aiguillage vers `createStripeWebhookService`;
 *   4. la traduction d'une `ServiceError` en statut HTTP.
 *
 * Toutes les regles d'acces (quel evenement ecrit quoi, depuis quel etat, et ce
 * qu'il ne doit jamais rendre) vivent dans `src/services/stripe-webhook/`.
 */

/**
 * Au-dela de ce delai, une ligne sans `completed_at` n'est plus un traitement
 * en cours (une fonction ne vit pas aussi longtemps): c'est un evenement qui
 * n'a jamais abouti et dont le retrait a echoue. Le premier rejeu de Stripe
 * arrive bien apres ce delai.
 */
const STALE_EVENT_MS = 5 * 60 * 1000;

function getWebhookSecret(): string {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    throw new Error('STRIPE_WEBHOOK_SECRET environment variable is not set');
  }
  return secret;
}

export async function POST(request: Request) {
  let stripe: ReturnType<typeof getStripe>;
  let webhookSecret: string;
  try {
    stripe = getStripe();
    webhookSecret = getWebhookSecret();
  } catch (err) {
    logger.error('Stripe webhook env vars missing', err);
    return NextResponse.json({ error: 'Server configuration error' }, { status: 500 });
  }

  // Tracks the stripe_events row inserted by THIS request so the outer catch can
  // roll it back if a handler throws - otherwise Stripe's retry would short-circuit
  // as "already processed" and the side effect would be permanently lost.
  let recordedEventId: string | null = null;
  try {
    const body = await request.text();
    const headersList = await headers();
    const signature = headersList.get('stripe-signature');

    if (!signature) {
      // Bruit d'internet (robots, curl): pas une panne. Journal info, pas d'alerte Sentry.
      logger.info('Missing stripe-signature header');
      return NextResponse.json({ error: 'Missing stripe-signature header' }, { status: 400 });
    }

    let event: Stripe.Event;

    try {
      event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown error';
      logger.error('Webhook signature verification failed', err, { errorMessage });
      return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
    }

    // Un evenement du mode TEST ne donne jamais d'acces en production: avec une
    // cle de test, la carte 4242 activait un abonnement sans paiement reel.
    // Consomme (200) et non refuse: un refus ferait rejouer Stripe trois jours
    // puis desactiver l'endpoint, pour une condition qui ne changera pas.
    if (process.env.VERCEL_ENV === 'production' && event.livemode === false) {
      logger.warn('Stripe test-mode event ignored in production', {
        eventId: event.id,
        eventType: event.type,
      });
      return NextResponse.json({ received: true, ignored: 'test_mode' });
    }

    // Utiliser admin client pour bypass RLS
    const supabase = createAdminClient();

    // Idempotency: short-circuit replayed events. INSERT ON CONFLICT DO NOTHING
    // atomically inserts the event id. If a row is returned, this is the first
    // time we see this event. If null/empty, Stripe is replaying (retries up to
    // 3 days, or manual dashboard resend) - return 200 without re-applying side
    // effects to the tenant state.
    const stripeCreatedAt = event.created ? new Date(event.created * 1000).toISOString() : null;
    const { data: insertedEvent, error: idempotencyError } = await supabase
      .from('stripe_events')
      .insert({
        id: event.id,
        type: event.type,
        stripe_created_at: stripeCreatedAt,
        // NULL explicite: la colonne vaut now() par defaut (lignes historiques).
        completed_at: null,
      })
      .select('id')
      .maybeSingle();

    if (idempotencyError && idempotencyError.code !== '23505') {
      logger.error('Failed to record Stripe event for idempotency', idempotencyError, {
        eventId: event.id,
        eventType: event.type,
      });
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }

    if (!insertedEvent) {
      // PRISE DE CONTROLE ATOMIQUE d'une ligne ancienne jamais aboutie. Une seule
      // ecriture conditionnelle: elle ne rend une ligne que si l'evenement n'a
      // jamais abouti ET n'est plus en cours, et elle rafraichit `processed_at`
      // dans le meme geste. Deux rejeux simultanes ne peuvent donc pas la
      // reprendre tous les deux (le second ne trouve plus de ligne ancienne).
      const staleBefore = new Date(Date.now() - STALE_EVENT_MS).toISOString();
      const { data: takenOver, error: takeoverError } = await supabase
        .from('stripe_events')
        .update({ processed_at: new Date().toISOString() })
        .eq('id', event.id)
        .is('completed_at', null)
        .lt('processed_at', staleBefore)
        .select('id')
        .maybeSingle();
      if (takeoverError) {
        // On ne sait pas si l'evenement a abouti. Repondre 200 ferait cesser les
        // rejeux de Stripe: exactement la perte que cette reprise doit fermer.
        logger.error('Failed to check Stripe event completion', takeoverError, {
          eventId: event.id,
          eventType: event.type,
        });
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
      }
      if (!takenOver) {
        // Audit B64: "rien a reprendre" veut dire abouti OU recent. Une ligne
        // recente sans `completed_at` peut etre celle d'une fonction tuee en
        // plein traitement: un 200 arretait les rejeux de Stripe et
        // l'evenement etait perdu. 409: pas de double traitement, et Stripe
        // rejoue plus tard (ligne alors aboutie ou reprenable).
        const { data: current, error: readError } = await supabase
          .from('stripe_events')
          .select('completed_at')
          .eq('id', event.id)
          .maybeSingle();
        if (readError) {
          logger.error('Failed to read Stripe event completion', readError, {
            eventId: event.id,
            eventType: event.type,
          });
          return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
        }
        if (current && current.completed_at === null) {
          logger.warn('Stripe event still in progress or interrupted, asking for a retry', {
            eventId: event.id,
            eventType: event.type,
          });
          return NextResponse.json({ error: 'Event in progress' }, { status: 409 });
        }
        logger.info('Stripe event already processed, skipping', {
          eventId: event.id,
          eventType: event.type,
        });
        return NextResponse.json({ received: true, idempotent: true });
      }
      logger.warn('Stripe event never completed, reprocessing', {
        eventId: event.id,
        eventType: event.type,
      });
    }

    // This request inserted the idempotency row; remember it for rollback on throw.
    recordedEventId = event.id;

    try {
      await createStripeWebhookService(supabase, stripe).handleEvent(event);
    } catch (err: unknown) {
      if (!(err instanceof ServiceError)) throw err;
      // Le gestionnaire a deja journalise la cause precise. Ce qui reste a faire
      // est propre a la route: retirer la ligne d'idempotence pour que le rejeu
      // de Stripe retraite l'evenement, puis rendre le statut HTTP.
      // supabase-js ne LEVE pas sur un echec: sans lire `error`, un retrait rate
      // passait inapercu et l'evenement n'etait jamais retraite (le rejeu de
      // Stripe trouvait la ligne et repondait "idempotent").
      const { error: rollbackError } = await supabase
        .from('stripe_events')
        .delete()
        .eq('id', event.id);
      if (rollbackError) {
        logger.error('Failed to roll back Stripe idempotency record', rollbackError, {
          eventId: event.id,
          eventType: event.type,
        });
      }
      return NextResponse.json({ error: err.message }, { status: serviceErrorToStatus(err.code) });
    }

    // La preuve du succes. Si cette ecriture echoue, l'evenement EST applique:
    // on repond 200 (Stripe ne rejoue pas) et on trace, sans rien defaire.
    const { error: completionError } = await supabase
      .from('stripe_events')
      .update({ completed_at: new Date().toISOString() })
      .eq('id', event.id);
    if (completionError) {
      logger.error('Failed to mark Stripe event as completed', completionError, {
        eventId: event.id,
        eventType: event.type,
      });
    }

    return NextResponse.json({ received: true });
  } catch (error: unknown) {
    logger.error('Webhook error', error);
    // Roll back the idempotency record on a thrown failure so Stripe's retry can
    // reprocess (mirrors the explicit ServiceError path). Uses a fresh admin
    // client because the in-try one is out of scope here.
    if (recordedEventId) {
      try {
        const { error: rollbackError } = await createAdminClient()
          .from('stripe_events')
          .delete()
          .eq('id', recordedEventId);
        if (rollbackError) throw rollbackError;
      } catch (rollbackErr) {
        logger.error('Failed to roll back Stripe idempotency record', rollbackErr, {
          eventId: recordedEventId,
        });
      }
    }
    return NextResponse.json({ error: 'Webhook handler failed' }, { status: 500 });
  }
}
