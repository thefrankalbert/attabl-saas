import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { logger } from '@/lib/logger';
import { createInboundForwardService } from '../inbound-forward.service';

const get = vi.fn();
const send = vi.fn();
const service = createInboundForwardService({
  resend: { emails: { receiving: { get }, send } } as never,
});

const EVENT = {
  type: 'email.received',
  data: {
    email_id: 'rec_1',
    from: 'Awa <awa@exemple.com>',
    to: ['support@attabl.com'],
    subject: 'Bonjour',
  },
};
const MAIL = {
  from: 'Awa <awa@exemple.com>',
  subject: 'Bonjour',
  reply_to: null,
  text: 'Salut <b>',
  html: null,
  headers: {},
  attachments: [],
};

describe('transfert des mails recus', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('INBOUND_FORWARD_TO', 'boite@exemple.org');
    get.mockResolvedValue({ data: MAIL, error: null });
    send.mockResolvedValue({ data: { id: 'x' }, error: null });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('nominal: sujet prefixe, expediteur en Reply-To, cle d idempotence', async () => {
    expect(await service.transferer(EVENT)).toBe('transfere');
    const [payload, opts] = send.mock.calls[0];
    expect(payload.to).toEqual(['boite@exemple.org']);
    expect(payload.subject).toBe('[support@attabl.com] Bonjour');
    expect(payload.replyTo).toBe('awa@exemple.com');
    expect(payload.html).toContain('&lt;b&gt;');
    expect(opts).toEqual({ idempotencyKey: 'transfert-recu-rec_1' });
  });

  it('variable absente: rien envoye, avertissement', async () => {
    vi.stubEnv('INBOUND_FORWARD_TO', '');
    expect(await service.transferer(EVENT)).toBe('ignore');
    expect(send).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalled();
  });

  it('doublon: meme cle d idempotence a chaque relance', async () => {
    await service.transferer(EVENT);
    await service.transferer(EVENT);
    expect(send.mock.calls[0][1]).toEqual(send.mock.calls[1][1]);
  });

  it('boucle: expediteur attabl.com, mail deja marque, destination attabl.com', async () => {
    await service.transferer({
      ...EVENT,
      data: { ...EVENT.data, from: 'notifications@attabl.com' },
    });
    get.mockResolvedValue({
      data: { ...MAIL, headers: { 'X-Attabl-Transfert': '1' } },
      error: null,
    });
    await service.transferer(EVENT);
    vi.stubEnv('INBOUND_FORWARD_TO', 'moi@attabl.com');
    await service.transferer(EVENT);
    expect(send).not.toHaveBeenCalled();
  });

  it('DMARC: rapports et mails vers dmarc@ non transferes', async () => {
    await service.transferer({ ...EVENT, data: { ...EVENT.data, to: ['dmarc@attabl.com'] } });
    await service.transferer({
      ...EVENT,
      data: { ...EVENT.data, subject: 'Report domain: attabl.com' },
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('echec d envoi: leve pour que Resend relance', async () => {
    send.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await expect(service.transferer(EVENT)).rejects.toThrow();
  });
});
