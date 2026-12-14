import { NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { closeCardCheckoutsAfterOrangeMoney } from '@/lib/billing/orange-money/close-card-checkouts';
import { tenantConfigTag } from '@/lib/cache-tags';
import { createAdminClient } from '@/lib/supabase/admin';
import { logger } from '@/lib/logger';
import { getClientIp, smsGatewayLimiter } from '@/lib/rate-limit';
import { verifySmsGatewaySignature } from '@/lib/billing/orange-money/verify-sms-gateway-signature';
import {
  smsGatewayWebhookSchema,
  type SmsGatewayMessage,
} from '@/lib/validations/sms-gateway.schema';
import { isBalanceKeyConfigured } from '@/lib/billing/orange-money/balance-cipher';
import { createMobileMoneySubscriptionService } from '@/services/mobile-money-subscription.service';
import { ServiceError } from '@/services/errors';

/**
 * Webhook du telephone ATTABL qui lit les SMS de paiement Orange Money
 * (application SMS Gateway for Android). Ordre : limite de debit, signature
 * HMAC, validation, telephone autorise, expediteur autorise, service.
 *
 * Variables d'environnement (jamais dans le depot) :
 *   SMS_GATEWAY_WEBHOOK_SECRET  cle de signature saisie dans l'application
 *   SMS_GATEWAY_DEVICE_IDS      identifiants des telephones autorises (virgules)
 *   ORANGE_MONEY_SMS_SENDERS    expediteurs Orange Money acceptes (virgules)
 *   ORANGE_MONEY_SIM_NUMBER     facultatif : emplacement (1, 2) de la SIM Orange
 *                               Money d'ATTABL sur un telephone double SIM
 * Sans l'une des trois premieres, la route refuse tout (503) : fail-closed.
 *
 * Une erreur interne rend 500 : l'application reessaie, et rejouer un SMS est
 * sans effet (numero de transaction unique).
 */

const MAX_BODY_BYTES = 64 * 1024;

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** Un expediteur alphanumerique (code court d'operateur) n'est pas une donnee personnelle. */
function senderForLog(sender: string): string {
  return /[a-z]/i.test(sender) ? sender.slice(0, 30) : 'numero';
}

export async function POST(request: Request): Promise<NextResponse> {
  const { success } = await smsGatewayLimiter.check(getClientIp(request));
  if (!success) return NextResponse.json({ error: 'Too many requests' }, { status: 429 });

  const secret = process.env.SMS_GATEWAY_WEBHOOK_SECRET ?? '';
  const devices = list(process.env.SMS_GATEWAY_DEVICE_IDS);
  const senders = list(process.env.ORANGE_MONEY_SMS_SENDERS);
  const simRaw = Number.parseInt(process.env.ORANGE_MONEY_SIM_NUMBER ?? '', 10);
  const simNumber = Number.isInteger(simRaw) ? simRaw : null;
  if (!secret || devices.length === 0 || senders.length === 0) {
    logger.error('sms-gateway: configuration absente');
    return NextResponse.json({ error: 'Unavailable' }, { status: 503 });
  }

  // Taille annoncee d'abord (rien n'est lu), puis taille reelle en octets.
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
  }
  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
  }

  const now = new Date();
  const signed = verifySmsGatewaySignature({
    secret,
    rawBody,
    timestamp: request.headers.get('x-timestamp'),
    signature: request.headers.get('x-signature'),
    nowSeconds: Math.floor(now.getTime() / 1000),
  });
  if (!signed) return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = smsGatewayWebhookSchema.safeParse(json);
  if (!parsed.success) {
    // Autre evenement (sms:sent, mms...) ou forme inconnue : accuse reception
    // sans rien faire, pour que l'application ne reessaie pas en boucle.
    return NextResponse.json({ ok: true, ignored: true });
  }

  const event = parsed.data;
  if (!devices.includes(event.deviceId.toLowerCase())) {
    logger.warn('sms-gateway: telephone non autorise');
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // Sans cle, aucun solde n'est verifie ni compare : tous les paiements partent
  // en console et un faux SMS au solde different passe inapercu (B10).
  if (!isBalanceKeyConfigured()) {
    logger.error('sms-gateway: MOBILE_MONEY_BALANCE_KEY absente, soldes non verifies');
  }
  const service = createMobileMoneySubscriptionService(createAdminClient());
  try {
    if (event.event === 'system:ping') {
      await service.recordPing(event.deviceId, now);
      return NextResponse.json({ ok: true });
    }

    const messages: SmsGatewayMessage[] =
      event.event === 'sms:received' ? [event.payload] : event.payload.messages;
    for (const message of messages) {
      // Telephone double SIM : seule la SIM Orange Money d'ATTABL compte.
      // Emplacement absent alors qu'une SIM est imposee : refuse (jamais ouvert par defaut).
      if (simNumber !== null && message.simNumber !== simNumber) {
        logger.info('sms-gateway: autre carte SIM, SMS ignore');
        continue;
      }
      const sender = (message.sender ?? message.phoneNumber ?? '').trim();
      if (!senders.includes(sender.toLowerCase())) {
        logger.info('sms-gateway: expediteur ignore', { sender: senderForLog(sender) });
        continue;
      }
      const receivedAt = message.receivedAt ? new Date(message.receivedAt) : now;
      const result = await service.recordSms(
        {
          deviceId: event.deviceId,
          sender,
          text: message.message,
          receivedAt: Number.isNaN(receivedAt.getTime()) ? now : receivedAt,
        },
        now,
      );
      logger.info('sms-gateway: SMS traite', {
        outcome: result.outcome,
        transactionRef: result.transactionRef,
      });
      // Restaurant degele ou prolonge : sa configuration en cache est perimee.
      if (result.tenantSlug) revalidateTag(tenantConfigTag(result.tenantSlug), { expire: 0 });
      if (result.tenantId) await closeCardCheckoutsAfterOrangeMoney(result.tenantId);
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    logger.error('sms-gateway: traitement impossible', {
      error: err instanceof ServiceError ? err.message : err,
    });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
