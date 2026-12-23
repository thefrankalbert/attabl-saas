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
    expect(payload.text).toContain('Repondre ecrira a : awa@exemple.com');
    expect(payload.from).toBe('Transfert attabl.com <notifications@attabl.com>');
    expect(payload.html).toContain('&lt;b&gt;');
    expect(payload.text).toContain('Message externe transfere, expediteur non verifie');
    expect(opts).toEqual({ idempotencyKey: 'transfert-recu-rec_1' });
  });

  it('HTML malveillant sans texte: aucun fragment repris', async () => {
    const mechant =
      '<p>Salut</p><script>alert(1)</script><a href="https://piege.example/x">Cliquez</a>' +
      '<form action="https://piege.example"><input name="p"></form><img src="https://piege.example/i.png">';
    get.mockResolvedValue({
      data: {
        ...MAIL,
        text: null,
        html: mechant,
        headers: { 'Authentication-Results': 'mx; spf=pass; dkim=pass; dmarc=pass' },
      },
      error: null,
    });
    await service.transferer(EVENT);
    const { html, text } = send.mock.calls[0][0];
    expect(html).toMatch(/^<pre[^>]*>[\s\S]*<\/pre>$/);
    expect(html.match(/<[a-z]+/gi)).toEqual(['<pre']);
    for (const interdit of ['<script', '<a ', '<form', '<img', 'href=']) {
      expect(html).not.toContain(interdit);
    }
    for (const fragment of ['alert', 'piege', 'Cliquez', 'Salut', 'input']) {
      expect(text).not.toContain(fragment);
      expect(html).not.toContain(fragment);
    }
    expect(text).toContain('Contenu HTML non transfere par securite');
    for (const interdit of ['<script', '<a ', '<form', '<img', 'href=']) {
      expect(text).not.toContain(interdit);
    }
    expect(text).not.toContain('Authentification');
    expect(text).not.toMatch(/SPF|DKIM|DMARC/);
  });

  it('temoin negatif: sans en-tete d authentification, rien n est invente; retours a la ligne neutralises', async () => {
    get.mockResolvedValue({
      data: { ...MAIL, subject: 'Hop\r\nBcc: x@y.z', from: 'a@b.c\r\nBcc: x@y.z' },
      error: null,
    });
    await service.transferer(EVENT);
    const p = send.mock.calls[0][0];
    expect(p.text).not.toContain('Authentification');
    expect(p.subject).not.toMatch(/[\r\n]/);
    expect(p.text.split('\n')[1]).toMatch(/^De : /);
    expect(p.text).not.toMatch(/\nBcc:/);
  });

  it('prefixe par received_for, replyTo invalide omis, tag, pieces jointes signalees', async () => {
    get.mockResolvedValue({
      data: {
        ...MAIL,
        received_for: ['x@autre.org', 'Contact@attabl.com'],
        reply_to: ['pas une adresse'],
        attachments: [{ id: 'a' }, { id: 'b' }],
      },
      error: null,
    });
    await service.transferer({ ...EVENT, data: { ...EVENT.data, to: ['liste@autre.org'] } });
    const p = send.mock.calls[0][0];
    expect(p.subject).toBe('[contact@attabl.com] Bonjour');
    expect('replyTo' in p).toBe(false);
    expect(p.tags).toEqual([{ name: 'type', value: 'transfert-recu' }]);
    expect(p.text).toContain('2 piece(s) jointe(s) non transferee(s)');
  });

  it('reply_to valide utilise; plafond refuse: rien envoye', async () => {
    get.mockResolvedValue({ data: { ...MAIL, reply_to: ['Bob <bob@exemple.net>'] }, error: null });
    await service.transferer(EVENT);
    expect(send.mock.calls[0][0].replyTo).toBe('bob@exemple.net');
    send.mockClear();
    const bloque = createInboundForwardService({
      resend: { emails: { receiving: { get }, send } } as never,
      transfertAutorise: async () => false,
    });
    expect(await bloque.transferer(EVENT)).toBe('ignore');
    expect(send).not.toHaveBeenCalled();
  });

  it('le plafond n est consulte ni pour un mail DMARC ni pour un mail de notre domaine; temoin: mail externe', async () => {
    const autorise = vi.fn(async () => true);
    const svc = createInboundForwardService({
      resend: { emails: { receiving: { get }, send } } as never,
      transfertAutorise: autorise,
    });
    await svc.transferer({ ...EVENT, data: { ...EVENT.data, to: ['dmarc@attabl.com'] } });
    await svc.transferer({ ...EVENT, data: { ...EVENT.data, from: 'x@attabl.com' } });
    expect(autorise).not.toHaveBeenCalled();
    expect(await svc.transferer(EVENT)).toBe('transfere');
    expect(autorise).toHaveBeenCalledTimes(1);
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
