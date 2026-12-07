import { describe, it, expect, beforeEach } from 'vitest';
import { estAdresseConnue, estAppareilConnu, marquerAppareilConnu } from '../appareil-connu';

/** Marques d'adresse du cookie d'appareil connu (limite par compte, H1). */
describe('cookie appareil: marques d adresse', () => {
  beforeEach(() => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'cle-de-test-service-role';
  });

  const cle = (n: number) => `${n}`.padStart(2, '0').repeat(16);

  it('une adresse marquee est reconnue, une autre non (temoin negatif)', () => {
    const cookie = marquerAppareilConnu(undefined, 'u-1', Date.now(), cle(1));
    expect(estAdresseConnue(cookie, cle(1))).toBe(true);
    expect(estAdresseConnue(cookie, cle(2))).toBe(false);
    expect(estAdresseConnue(undefined, cle(1))).toBe(false);
  });

  it('champ separe: marquer un compte sans adresse garde les adresses, et inversement', () => {
    let cookie = marquerAppareilConnu(undefined, 'u-1', Date.now(), cle(1));
    cookie = marquerAppareilConnu(cookie, 'u-2');
    expect(estAdresseConnue(cookie, cle(1))).toBe(true);
    expect(estAppareilConnu(cookie, 'u-1')).toBe(true);
    expect(estAppareilConnu(cookie, 'u-2')).toBe(true);
  });

  it('borne a 5 adresses, les plus recentes gardees', () => {
    let cookie: string | undefined;
    for (let i = 1; i <= 6; i++)
      cookie = marquerAppareilConnu(cookie, `u-${i}`, Date.now(), cle(i));
    expect(estAdresseConnue(cookie, cle(1))).toBe(false);
    for (let i = 2; i <= 6; i++) expect(estAdresseConnue(cookie, cle(i))).toBe(true);
  });

  it('cookie sans marque d adresse (ancien format): adresse inconnue', () => {
    const ancien = marquerAppareilConnu(undefined, 'u-1');
    expect(estAppareilConnu(ancien, 'u-1')).toBe(true);
    expect(estAdresseConnue(ancien, cle(1))).toBe(false);
  });
});
