/**
 * Adaptateur Redis de la veille de la base (src/lib/veille-base.ts): les cles
 * de panne et leurs durees de vie, contre un faux Redis en memoire qui imite
 * SET NX EX, GETDEL, DEL et la transaction MULTI d'Upstash.
 */
import { describe, it, expect, vi } from 'vitest';
import type { Redis } from '@upstash/redis';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/services/email.service', () => ({ sendAlerteExploitationEmail: vi.fn() }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { creerEtatPanne } from '../veille-base';

interface Entree {
  valeur: string;
  ex?: number;
}

function fauxRedis() {
  const cles = new Map<string, Entree>();
  const getdel = (k: string) => {
    const v = cles.get(k)?.valeur ?? null;
    cles.delete(k);
    return v;
  };
  const redis = {
    async set(k: string, valeur: string, opts?: { nx?: boolean; ex?: number }) {
      if (opts?.nx && cles.has(k)) return null;
      cles.set(k, { valeur, ex: opts?.ex });
      return 'OK';
    },
    async get(k: string) {
      return cles.get(k)?.valeur ?? null;
    },
    async getdel(k: string) {
      return getdel(k);
    },
    async del(...ks: string[]) {
      ks.forEach((k) => cles.delete(k));
      return ks.length;
    },
    multi() {
      const ops: string[] = [];
      const chaine = {
        getdel(k: string) {
          ops.push(k);
          return chaine;
        },
        async exec() {
          return ops.map(getdel);
        },
      };
      return chaine;
    },
  };
  return { cles, redis: redis as unknown as Redis };
}

const T0 = new Date('2026-12-17T10:09:00Z');

describe('adaptateur Redis de la veille', () => {
  it('debut note une seule fois, avec une duree de vie', async () => {
    const { cles, redis } = fauxRedis();
    const etat = creerEtatPanne(redis);
    expect(await etat.noterDebut(T0)).toBe(T0.toISOString());
    expect(await etat.noterDebut(new Date('2026-12-17T10:12:00Z'))).toBe(T0.toISOString());
    expect(cles.get('veille-base:debut')?.ex).toBeGreaterThan(0);
  });

  it('creneau: une fois par heure, et "alertee" posee en meme temps', async () => {
    const { cles, redis } = fauxRedis();
    const etat = creerEtatPanne(redis);
    expect(await etat.prendreCreneauAlerte()).toBe('pris_premier');
    expect(await etat.prendreCreneauAlerte()).toBe('occupe');
    expect(cles.get('veille-base:alerte')?.ex).toBe(3600);
    expect(cles.get('veille-base:alertee')?.ex).toBeGreaterThan(0);
  });

  it('premiere alerte refusee: relacher efface tout, la suivante redevient la premiere', async () => {
    const { cles, redis } = fauxRedis();
    const etat = creerEtatPanne(redis);
    await etat.prendreCreneauAlerte();
    await etat.relacherCreneau(true);
    expect(cles.size).toBe(0);
    expect(await etat.prendreCreneauAlerte()).toBe('pris_premier');
  });

  it('renvoi refuse apres une alerte recue: "alertee" reste (le retablie partira)', async () => {
    const { cles, redis } = fauxRedis();
    const etat = creerEtatPanne(redis);
    await etat.prendreCreneauAlerte();
    await redis.del('veille-base:alerte'); // l'heure passe
    expect(await etat.prendreCreneauAlerte()).toBe('pris');
    await etat.relacherCreneau(false);
    expect(cles.has('veille-base:alerte')).toBe(false);
    expect(cles.has('veille-base:alertee')).toBe(true);
  });

  it('fin de panne alertee: debut et "alertee" tombent, le verrou horaire reste', async () => {
    const { cles, redis } = fauxRedis();
    const etat = creerEtatPanne(redis);
    await etat.noterDebut(T0);
    await etat.prendreCreneauAlerte();
    expect(await etat.finirPanne()).toEqual({ debut: T0.toISOString(), alertee: true });
    // Base qui oscille: pas de nouvelle alerte avant l'expiration du verrou.
    expect([...cles.keys()]).toEqual(['veille-base:alerte']);
    await etat.noterDebut(T0);
    expect(await etat.prendreCreneauAlerte()).toBe('occupe');
  });

  it('second SET en echec: le creneau est rendu et l erreur remonte (repli horaire)', async () => {
    const { cles, redis } = fauxRedis();
    const setReel = redis.set.bind(redis);
    vi.spyOn(redis, 'set').mockImplementation(async (k, v, o) => {
      if (k === 'veille-base:alertee') throw new Error('redis tombe');
      return setReel(k, v, o as never);
    });
    await expect(creerEtatPanne(redis).prendreCreneauAlerte()).rejects.toThrow('redis tombe');
    expect(cles.has('veille-base:alerte')).toBe(false);
  });

  it('fin de panne jamais alertee: le verrou horaire reste en place', async () => {
    const { cles, redis } = fauxRedis();
    const etat = creerEtatPanne(redis);
    await etat.noterDebut(T0);
    await redis.set('veille-base:alerte', '1', { nx: true, ex: 3600 });
    expect(await etat.finirPanne()).toEqual({ debut: T0.toISOString(), alertee: false });
    expect(cles.has('veille-base:alerte')).toBe(true);
  });

  it('pas de panne en cours: null', async () => {
    const { redis } = fauxRedis();
    expect(await creerEtatPanne(redis).finirPanne()).toBeNull();
  });
});
