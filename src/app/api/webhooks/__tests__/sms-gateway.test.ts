import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const check = vi.fn();
vi.mock('@/lib/rate-limit', () => ({
  smsGatewayLimiter: { check: (...a: unknown[]) => check(...a) },
  getClientIp: vi.fn().mockReturnValue('127.0.0.1'),
}));
const logError = vi.fn();
vi.mock('@/lib/logger', () => ({
  logger: { error: (...a: unknown[]) => logError(...a), warn: vi.fn(), info: vi.fn() },
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn(() => ({})) }));

const recordSms = vi.fn();
const recordPing = vi.fn();
const closeCheckouts = vi.fn();
vi.mock('@/lib/billing/orange-money/close-card-checkouts', () => ({
  closeCardCheckoutsAfterOrangeMoney: (...a: unknown[]) => closeCheckouts(...a),
}));
const revalidate = vi.fn();
vi.mock('next/cache', () => ({ revalidateTag: (...a: unknown[]) => revalidate(...a) }));
vi.mock('@/services/mobile-money-subscription.service', () => ({
  createMobileMoneySubscriptionService: () => ({ recordSms, recordPing }),
}));

import { POST } from '@/app/api/webhooks/sms-gateway/route';

const SECRET = 'cle-de-test';
const SMS =
  'Cher client, vous avez recu 39000.0 FCFA de 70000000 X. Votre solde est de 1 FCFA. ID Trans: CI261212.0900.11112222.';

function request(body: unknown, opts: { secret?: string; ts?: number } = {}): Request {
  const raw = JSON.stringify(body);
  const ts = String(opts.ts ?? Math.floor(Date.now() / 1000));
  const sig = createHmac('sha256', opts.secret ?? SECRET)
    .update(raw + ts)
    .digest('hex');
  return new Request('http://localhost/api/webhooks/sms-gateway', {
    method: 'POST',
    headers: { 'x-timestamp': ts, 'x-signature': sig, 'content-type': 'application/json' },
    body: raw,
  });
}

const smsEvent = (sender = 'OrangeMoney', deviceId = 'tel-1') => ({
  event: 'sms:received',
  deviceId,
  payload: { messageId: 'm1', message: SMS, sender, receivedAt: '2026-12-12T10:00:00Z' },
});

beforeEach(() => {
  vi.clearAllMocks();
  check.mockResolvedValue({ success: true });
  recordSms.mockResolvedValue({ outcome: 'applied', transactionRef: 'CI261212.0900.11112222' });
  process.env.SMS_GATEWAY_WEBHOOK_SECRET = SECRET;
  process.env.SMS_GATEWAY_DEVICE_IDS = 'tel-1';
  process.env.ORANGE_MONEY_SMS_SENDERS = 'OrangeMoney';
  delete process.env.ORANGE_MONEY_SIM_NUMBER;
});

describe('POST /api/webhooks/sms-gateway', () => {
  it('transmet un SMS signe, d un telephone et d un expediteur autorises', async () => {
    const res = await POST(request(smsEvent()));
    expect(res.status).toBe(200);
    expect(recordSms).toHaveBeenCalledWith(
      expect.objectContaining({ deviceId: 'tel-1', sender: 'OrangeMoney', text: SMS }),
      expect.any(Date),
    );
  });

  it('telephone double SIM : ignore un SMS arrive sur l autre carte', async () => {
    process.env.ORANGE_MONEY_SIM_NUMBER = '1';
    const other = smsEvent();
    const res = await POST(request({ ...other, payload: { ...other.payload, simNumber: 2 } }));
    expect(res.status).toBe(200);
    expect(recordSms).not.toHaveBeenCalled();
    // Temoin : la bonne carte passe.
    await POST(request({ ...other, payload: { ...other.payload, simNumber: 1 } }));
    expect(recordSms).toHaveBeenCalledTimes(1);
  });

  it('cle du solde absente : alerte (sinon tout part en console sans raison visible)', async () => {
    vi.stubEnv('MOBILE_MONEY_BALANCE_KEY', '');
    await POST(request(smsEvent()));
    expect(logError).toHaveBeenCalledWith(expect.stringContaining('MOBILE_MONEY_BALANCE_KEY'));
    // Temoin : cle posee, aucune alerte.
    logError.mockClear();
    vi.stubEnv('MOBILE_MONEY_BALANCE_KEY', Buffer.alloc(32, 1).toString('base64'));
    await POST(request(smsEvent()));
    expect(logError).not.toHaveBeenCalledWith(expect.stringContaining('MOBILE_MONEY_BALANCE_KEY'));
    vi.unstubAllEnvs();
  });

  it('SIM imposee mais emplacement absent : SMS refuse (jamais ouvert par defaut)', async () => {
    process.env.ORANGE_MONEY_SIM_NUMBER = '1';
    const res = await POST(request(smsEvent()));
    expect(res.status).toBe(200);
    expect(recordSms).not.toHaveBeenCalled();
  });

  it('paiement applique : vide le cache du restaurant et ferme ses sessions carte', async () => {
    recordSms.mockResolvedValueOnce({ outcome: 'applied', tenantId: 't-1', tenantSlug: 'resto' });
    await POST(request(smsEvent()));
    expect(revalidate).toHaveBeenCalledWith('tenant-config:resto', { expire: 0 });
    expect(closeCheckouts).toHaveBeenCalledWith('t-1');
  });

  it('refuse une signature faite avec une autre cle (faux SMS)', async () => {
    const res = await POST(request(smsEvent(), { secret: 'pirate' }));
    expect(res.status).toBe(401);
    expect(recordSms).not.toHaveBeenCalled();
  });

  it('refuse un rejeu ancien', async () => {
    const res = await POST(request(smsEvent(), { ts: Math.floor(Date.now() / 1000) - 3600 }));
    expect(res.status).toBe(401);
  });

  it('refuse un telephone inconnu', async () => {
    const res = await POST(request(smsEvent('OrangeMoney', 'tel-pirate')));
    expect(res.status).toBe(403);
    expect(recordSms).not.toHaveBeenCalled();
  });

  it('ignore un SMS d un autre expediteur (imitation depuis un numero)', async () => {
    const res = await POST(request(smsEvent('+22670000000')));
    expect(res.status).toBe(200);
    expect(recordSms).not.toHaveBeenCalled();
  });

  it('enregistre le signal de vie du telephone', async () => {
    const res = await POST(request({ event: 'system:ping', deviceId: 'tel-1' }));
    expect(res.status).toBe(200);
    expect(recordPing).toHaveBeenCalledWith('tel-1', expect.any(Date));
  });

  it('refuse tout sans configuration (fail-closed)', async () => {
    delete process.env.SMS_GATEWAY_WEBHOOK_SECRET;
    const res = await POST(request(smsEvent()));
    expect(res.status).toBe(503);
  });

  it('respecte la limite de debit', async () => {
    check.mockResolvedValue({ success: false });
    expect((await POST(request(smsEvent()))).status).toBe(429);
  });

  it('rend 500 sur erreur interne pour que le telephone reessaie', async () => {
    recordSms.mockRejectedValue(new Error('db'));
    expect((await POST(request(smsEvent()))).status).toBe(500);
  });
});
