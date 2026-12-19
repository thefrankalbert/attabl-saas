/**
 * Panne du 17/12/2026: la base est restee injoignable 25 h et les alertes,
 * noyees dans le bruit, n'ont pas ete lues. La veille envoie un e-mail apres
 * 2 min de panne continue, au plus un par heure, puis un e-mail "retablie".
 * Temoins: base joignable, sonde ratee isolee et base qui oscille = 0 e-mail.
 */
import { describe, it, expect, vi } from 'vitest';
import { createVeilleBaseService, type EtatPanne } from '../veille-base.service';

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

/** Etat en memoire qui se comporte comme l'adaptateur Redis (src/lib/veille-base.ts). */
function etatMemoire(): EtatPanne {
  let debut: string | null = null;
  let creneauPris = false;
  let alertee = false;
  return {
    async noterDebut(maintenant) {
      debut ??= maintenant.toISOString();
      return debut;
    },
    async prendreCreneauAlerte() {
      if (creneauPris) return 'occupe';
      creneauPris = true;
      const premier = !alertee;
      alertee = true;
      return premier ? 'pris_premier' : 'pris';
    },
    async relacherCreneau(premier) {
      creneauPris = false;
      if (premier) alertee = false;
    },
    async finirPanne() {
      if (!debut) return null;
      const fin = { debut, alertee };
      debut = null;
      alertee = false;
      return fin;
    },
  };
}

function veille(opts: { base: boolean[]; etat?: EtatPanne | null; destinataire?: string | null }) {
  const reponses = [...opts.base];
  const envoyer = vi.fn<(sujet: string, texte: string) => Promise<boolean>>(async () => true);
  const service = createVeilleBaseService({
    sonderBase: async () => reponses.shift() ?? true,
    etat: opts.etat === undefined ? etatMemoire() : opts.etat,
    envoyer,
    destinataire: opts.destinataire === undefined ? 'proprio@exemple.com' : opts.destinataire,
  });
  return { service, envoyer };
}

const T0 = new Date('2026-12-17T10:09:00Z');
const plus = (min: number) => new Date(T0.getTime() + min * 60_000);

/** Fait tourner la veille une fois par minute, de la minute 0 a n - 1. */
async function minutes(service: ReturnType<typeof veille>['service'], n: number) {
  const verdicts: string[] = [];
  for (let m = 0; m < n; m++) verdicts.push(await service.veiller(plus(m)));
  return verdicts;
}

describe('veille de la base', () => {
  it('temoin: base joignable, aucun e-mail', async () => {
    const { service, envoyer } = veille({ base: [true, true, true] });
    expect(await minutes(service, 3)).toEqual(['base_ok', 'base_ok', 'base_ok']);
    expect(envoyer).not.toHaveBeenCalled();
  });

  it('temoin: une sonde ratee isolee n envoie rien, pas meme "retablie"', async () => {
    const { service, envoyer } = veille({ base: [true, false, true, true] });
    expect(await minutes(service, 4)).toEqual([
      'base_ok',
      'panne_en_observation',
      'base_ok',
      'base_ok',
    ]);
    expect(envoyer).not.toHaveBeenCalled();
  });

  it('temoin: une base qui oscille sans franchir le seuil n envoie rien', async () => {
    const oscille = Array.from({ length: 60 }, (_, i) => i % 3 !== 2); // 2 echecs, 1 succes
    const { service, envoyer } = veille({ base: oscille.map((ok) => !ok) });
    await minutes(service, 60);
    expect(envoyer).not.toHaveBeenCalled();
  });

  it('base qui oscille au-dessus du seuil (3 min en panne, 1 min ok): 2 e-mails par heure au plus', async () => {
    const base = Array.from({ length: 60 }, (_, i) => i % 4 === 3);
    const { service, envoyer } = veille({ base });
    await minutes(service, 60);
    expect(envoyer).toHaveBeenCalledTimes(2);
    expect(envoyer.mock.calls[0][0]).toMatch(/ne repond plus/);
    expect(envoyer.mock.calls[1][0]).toMatch(/repond de nouveau/);
  });

  it('panne continue: un e-mail a la 3e sonde ratee (2 min), puis plus rien dans l heure', async () => {
    const { service, envoyer } = veille({ base: Array(10).fill(false) });
    const verdicts = await minutes(service, 10);
    expect(verdicts.slice(0, 3)).toEqual([
      'panne_en_observation',
      'panne_en_observation',
      'panne_alerte_envoyee',
    ]);
    expect(verdicts.slice(3).every((v) => v === 'panne_deja_signalee')).toBe(true);
    expect(envoyer).toHaveBeenCalledTimes(1);
    const [sujet, texte] = envoyer.mock.calls[0];
    expect(sujet).toMatch(/ne repond plus/);
    expect(texte).toContain('2026-12-17T10:09:00.000Z');
  });

  it('retour apres une panne signalee: un e-mail "retablie" avec la duree, une seule fois', async () => {
    const { service, envoyer } = veille({ base: [false, false, false] });
    await minutes(service, 3);
    expect(await service.veiller(plus(92))).toBe('base_retablie');
    expect(await service.veiller(plus(93))).toBe('base_ok');
    expect(envoyer).toHaveBeenCalledTimes(2);
    const [sujet, texte] = envoyer.mock.calls[1];
    expect(sujet).toMatch(/repond de nouveau/);
    expect(texte).toContain('1 h 32 min');
    // La contrepartie du verrou horaire est dite a l'exploitant.
    expect(texte).toContain('fin de cette heure');
  });

  it('sans adresse d alerte: rien ne part, le verdict le dit', async () => {
    const { service, envoyer } = veille({ base: [false, false, false], destinataire: null });
    expect((await minutes(service, 3))[2]).toBe('panne_sans_destinataire');
    expect(envoyer).not.toHaveBeenCalled();
  });

  it('envoi refuse par Resend: le verdict le dit, et pas de "retablie" ensuite', async () => {
    const { service, envoyer } = veille({ base: [false, false, false, true] });
    envoyer.mockResolvedValueOnce(false);
    expect((await minutes(service, 3))[2]).toBe('panne_alerte_echouee');
    expect(await service.veiller(plus(3))).toBe('base_ok');
    expect(envoyer).toHaveBeenCalledTimes(1);
  });

  it('envoi refuse par Resend: la minute suivante reessaie, pas une heure plus tard', async () => {
    const { service, envoyer } = veille({ base: Array(4).fill(false) });
    envoyer.mockResolvedValueOnce(false);
    expect(await minutes(service, 4)).toEqual([
      'panne_en_observation',
      'panne_en_observation',
      'panne_alerte_echouee',
      'panne_alerte_envoyee',
    ]);
  });

  it('renvoi horaire refuse apres une alerte recue: le "retablie" part quand meme', async () => {
    const etat = etatMemoire();
    const { service, envoyer } = veille({ base: [false, false, false, false, true], etat });
    await minutes(service, 3);
    // L'heure suivante, le creneau se libere et le renvoi est refuse par Resend.
    await etat.relacherCreneau(false);
    envoyer.mockResolvedValueOnce(false);
    expect(await service.veiller(plus(62))).toBe('panne_alerte_echouee');
    expect(await service.veiller(plus(63))).toBe('base_retablie');
    expect(envoyer.mock.calls.at(-1)?.[0]).toMatch(/repond de nouveau/);
  });

  it('seuil tolerant au decalage du cron: alerte a la minute 2 meme a 119,4 s', async () => {
    const { service, envoyer } = veille({ base: [false, false, false] });
    await service.veiller(new Date(T0.getTime() + 800));
    await service.veiller(plus(1));
    expect(await service.veiller(new Date(T0.getTime() + 120_200))).toBe('panne_alerte_envoyee');
    expect(envoyer).toHaveBeenCalledTimes(1);
  });

  it('sans Redis: repli sans etat, un e-mail par heure (minute 0) seulement', async () => {
    const { service, envoyer } = veille({ base: [false, false, false], etat: null });
    expect(await service.veiller(new Date('2026-12-17T10:59:00Z'))).toBe('panne_deja_signalee');
    expect(await service.veiller(new Date('2026-12-17T11:00:00Z'))).toBe('panne_alerte_envoyee');
    expect(await service.veiller(new Date('2026-12-17T11:01:00Z'))).toBe('panne_deja_signalee');
    expect(envoyer).toHaveBeenCalledTimes(1);
  });

  it('Redis en panne lui aussi: repli horaire au lieu d une exception', async () => {
    const casse: EtatPanne = {
      noterDebut: async () => {
        throw new Error('redis injoignable');
      },
      prendreCreneauAlerte: async () => 'pris_premier',
      relacherCreneau: async () => undefined,
      finirPanne: async () => null,
    };
    const { service, envoyer } = veille({ base: [false, false], etat: casse });
    expect(await service.veiller(new Date('2026-12-17T11:00:00Z'))).toBe('panne_alerte_envoyee');
    expect(await service.veiller(new Date('2026-12-17T11:05:00Z'))).toBe('panne_deja_signalee');
    expect(envoyer).toHaveBeenCalledTimes(1);
  });
});
