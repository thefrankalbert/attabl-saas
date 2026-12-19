import { beforeEach, describe, expect, it, vi } from 'vitest';

async function neuf() {
  vi.resetModules();
  return import('../limite-sonde');
}

describe('sondeAutorisee', () => {
  beforeEach(() => vi.resetModules());

  it('600 appels par minute et par adresse passent, le 601e est refuse', async () => {
    const { sondeAutorisee, PLAFOND_SONDE } = await neuf();
    expect(PLAFOND_SONDE).toBe(600);
    for (let i = 0; i < 600; i++) expect(sondeAutorisee('1.2.3.4', 1_000)).toBe(true);
    expect(sondeAutorisee('1.2.3.4', 1_000)).toBe(false);
  });

  it('temoin: une autre adresse n est pas touchee par la rafale', async () => {
    const { sondeAutorisee } = await neuf();
    for (let i = 0; i < 601; i++) sondeAutorisee('1.2.3.4', 1_000);
    expect(sondeAutorisee('5.6.7.8', 1_000)).toBe(true);
  });

  it('la fenetre se rouvre apres une minute', async () => {
    const { sondeAutorisee } = await neuf();
    for (let i = 0; i < 601; i++) sondeAutorisee('1.2.3.4', 1_000);
    expect(sondeAutorisee('1.2.3.4', 60_999)).toBe(false);
    expect(sondeAutorisee('1.2.3.4', 61_000)).toBe(true);
  });

  it('memoire bornee: au-dela de 10 000 adresses, les compteurs repartent de zero', async () => {
    const { sondeAutorisee } = await neuf();
    for (let i = 0; i < 601; i++) sondeAutorisee('cible', 1_000);
    for (let i = 0; i < 10_000; i++) sondeAutorisee(`a${i}`, 1_000);
    expect(sondeAutorisee('cible', 1_000)).toBe(true);
  });
});
