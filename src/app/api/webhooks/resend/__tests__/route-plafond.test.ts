import { createHmac } from 'node:crypto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { autorise, get, send } = vi.hoisted(() => ({
  autorise: vi.fn(),
  get: vi.fn(),
  send: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
vi.mock('@/lib/rate-limit', () => ({
  kitchenItemLimiter: { check: async () => ({ success: true, limit: 0, remaining: 0, reset: 0 }) },
  getClientIp: () => '1.2.3.4',
  transfertRecuAutorise: autorise,
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }));
vi.mock('resend', () => ({
  Resend: class {
    emails = { receiving: { get }, send };
  },
}));

import { logger } from '@/lib/logger';
import { POST } from '../route';

const CLE = Buffer.from('cle-de-test-du-webhook-resend-32o');
const CORPS = JSON.stringify({
  type: 'email.received',
  data: { email_id: 'rec_9', from: 'awa@exemple.com', to: ['support@attabl.com'], subject: 'Hi' },
});

function requete(): Request {
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = createHmac('sha256', CLE).update(`msg_1.${ts}.${CORPS}`).digest('base64');
  return new Request('https://attabl.com/api/webhooks/resend', {
    method: 'POST',
    headers: { 'svix-id': 'msg_1', 'svix-timestamp': ts, 'svix-signature': `v1,${sig}` },
    body: CORPS,
  });
}

describe('webhook Resend: plafond de transfert', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('RESEND_WEBHOOK_SECRET', `whsec_${CLE.toString('base64')}`);
    vi.stubEnv('INBOUND_FORWARD_TO', 'boite@exemple.org');
    vi.stubEnv('RESEND_API_KEY', 're_test');
    get.mockResolvedValue({
      data: { from: 'awa@exemple.com', subject: 'Hi', text: 'x', headers: {}, attachments: [] },
      error: null,
    });
    send.mockResolvedValue({ data: { id: 'x' }, error: null });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('au-dela du plafond: 200, ni lecture ni envoi, avertissement sans contenu', async () => {
    autorise.mockResolvedValue(false);
    const res = await POST(requete());
    expect(res.status).toBe(200);
    expect(autorise).toHaveBeenCalledWith('rec_9');
    expect(send).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    const avert = JSON.stringify(vi.mocked(logger.warn).mock.calls);
    expect(avert).toContain('plafond atteint');
    expect(avert).not.toContain('awa@exemple.com');
  });

  it('temoin: sous le plafond, le mail est envoye', async () => {
    autorise.mockResolvedValue(true);
    const res = await POST(requete());
    expect(res.status).toBe(200);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
