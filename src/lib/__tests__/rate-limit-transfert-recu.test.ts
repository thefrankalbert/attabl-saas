/**
 * Plafond de 25 transferts par jour des mails recus: sous le plafond, au-dela,
 * relance du meme mail (comptee une seule fois), Redis en panne (refus).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { logger } from '@/lib/logger';

vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

const etat = {
  marqueurs: new Set<string>(),
  limitOk: true,
  limitCalls: 0,
  redisPanne: false,
  delPanne: false,
  limitPanne: false,
  reglage: null as { jetons: number; fenetre: string } | null,
  supprimes: [] as string[],
};

vi.mock('@upstash/redis', () => ({
  Redis: class {
    async set(cle: string, _v: string, opts: { nx: boolean; ex: number }) {
      if (etat.redisPanne) throw new Error('redis injoignable');
      expect(opts).toEqual({ nx: true, ex: 86_400 });
      if (etat.marqueurs.has(cle)) return null;
      etat.marqueurs.add(cle);
      return 'OK';
    }
    async del(cle: string) {
      if (etat.delPanne) throw new Error('del impossible');
      etat.supprimes.push(cle);
      etat.marqueurs.delete(cle);
    }
  },
}));

vi.mock('@upstash/ratelimit', () => {
  class FakeRatelimit {
    reglage: { jetons: number; fenetre: string };
    constructor(opts: { limiter: { jetons: number; fenetre: string } }) {
      this.reglage = opts.limiter;
    }
    async limit(id: string) {
      if (this.reglage.jetons !== 25) return { success: true, limit: 0, remaining: 0, reset: 0 };
      etat.reglage = this.reglage;
      etat.limitCalls += 1;
      expect(id).toBe('global');
      if (etat.limitPanne) throw new Error('upstash injoignable');
      return { success: etat.limitOk, limit: 25, remaining: 0, reset: Date.now() + 1000 };
    }
    static slidingWindow(jetons: number, fenetre: string) {
      return { jetons, fenetre };
    }
  }
  return { Ratelimit: FakeRatelimit };
});

async function charger(avecRedis = true) {
  vi.resetModules();
  if (avecRedis) {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://exemple.upstash.io');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'jeton-de-test');
  } else {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
  }
  return import('../rate-limit');
}

describe('transfertRecuAutorise', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    etat.marqueurs.clear();
    etat.supprimes = [];
    Object.assign(etat, {
      limitOk: true,
      limitCalls: 0,
      redisPanne: false,
      limitPanne: false,
      delPanne: false,
    });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('sous le plafond: autorise et compte une fois; plafond regle a 25 par 24 h', async () => {
    const { transfertRecuAutorise } = await charger();
    expect(await transfertRecuAutorise('m1')).toBe(true);
    expect(etat.limitCalls).toBe(1);
    expect(etat.reglage).toEqual({ jetons: 25, fenetre: '24 h' });
  });

  it('au-dela du plafond: refuse et retire le marqueur', async () => {
    const { transfertRecuAutorise } = await charger();
    etat.limitOk = false;
    expect(await transfertRecuAutorise('m2')).toBe(false);
    expect(etat.supprimes).toEqual(['attabl:transfert-recu-vu:m2']);
  });

  it('relance du meme email_id: passe sans decompter; temoin: un autre id decompte', async () => {
    const { transfertRecuAutorise } = await charger();
    expect(await transfertRecuAutorise('m3')).toBe(true);
    expect(await transfertRecuAutorise('m3')).toBe(true);
    expect(await transfertRecuAutorise('m3')).toBe(true);
    expect(etat.limitCalls).toBe(1);
    expect(await transfertRecuAutorise('m4')).toBe(true);
    expect(etat.limitCalls).toBe(2);
  });

  it('relance d un mail refuse: refusee de nouveau, jamais transferee', async () => {
    const { transfertRecuAutorise } = await charger();
    etat.limitOk = false;
    expect(await transfertRecuAutorise('m5')).toBe(false);
    expect(await transfertRecuAutorise('m5')).toBe(false);
    expect(etat.limitCalls).toBe(2);
  });

  it('Redis en panne (marqueur): refuse; temoin: Redis sain autorise', async () => {
    const { transfertRecuAutorise } = await charger();
    etat.redisPanne = true;
    expect(await transfertRecuAutorise('m6')).toBe(false);
    etat.redisPanne = false;
    expect(await transfertRecuAutorise('m6')).toBe(true);
  });

  it('plafond refuse et retrait du marqueur impossible: refuse quand meme, erreur journalisee', async () => {
    const { transfertRecuAutorise } = await charger();
    etat.limitOk = false;
    etat.delPanne = true;
    expect(await transfertRecuAutorise('m9')).toBe(false);
    expect(logger.error).toHaveBeenCalled();
  });

  it('Redis en panne (limiteur): refuse (fail-closed)', async () => {
    const { transfertRecuAutorise } = await charger();
    etat.limitPanne = true;
    expect(await transfertRecuAutorise('m7')).toBe(false);
  });

  it('Redis non configure: refuse en production, passe hors production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(await (await charger(false)).transfertRecuAutorise('m8')).toBe(false);
    vi.stubEnv('NODE_ENV', 'development');
    expect(await (await charger(false)).transfertRecuAutorise('m8')).toBe(true);
  });
});
