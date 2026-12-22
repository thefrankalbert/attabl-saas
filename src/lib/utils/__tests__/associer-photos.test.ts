import { describe, expect, it } from 'vitest';
import { associerPhotos, normaliserNom } from '../associer-photos';

const items = [
  { id: 'a', name: 'Poulet yassa' },
  { id: 'b', name: 'Tô sauce gombo' },
  { id: 'c', name: 'Brochettes de viande' },
  { id: 'd', name: 'Brochettes de poisson' },
  { id: 'e', name: 'Jus de bissap' },
];

describe('normaliserNom', () => {
  it('sans extension, accents, casse ni separateurs', () => {
    expect(normaliserNom('Tô_sauce-GOMBO.JPG')).toBe('to sauce gombo');
    expect(normaliserNom('  jus   de bissap (2).webp')).toBe('jus de bissap 2');
  });
});

describe('associerPhotos (defaut 18 du 18/12)', () => {
  it('nom exact, accents et casse ignores', () => {
    expect(associerPhotos(['to-sauce-gombo.jpg', 'POULET_YASSA.png'], items)).toEqual([
      { fichier: 'to-sauce-gombo.jpg', itemId: 'b' },
      { fichier: 'POULET_YASSA.png', itemId: 'a' },
    ]);
  });

  it('nom contenu dans le fichier, sans ambiguite', () => {
    expect(associerPhotos(['IMG 2025 jus de bissap.jpg'], items)).toEqual([
      { fichier: 'IMG 2025 jus de bissap.jpg', itemId: 'e' },
    ]);
  });

  it('ambigu ou inconnu : pas d association (temoin)', () => {
    expect(associerPhotos(['brochettes.jpg', 'IMG_0042.jpg'], items)).toEqual([
      { fichier: 'brochettes.jpg', itemId: null },
      { fichier: 'IMG_0042.jpg', itemId: null },
    ]);
  });

  it('deux fichiers pour le meme article : seul le premier est associe', () => {
    expect(associerPhotos(['poulet yassa.jpg', 'poulet-yassa (1).jpg'], items)).toEqual([
      { fichier: 'poulet yassa.jpg', itemId: 'a' },
      { fichier: 'poulet-yassa (1).jpg', itemId: null },
    ]);
  });

  it('le nom exact l emporte sur un nom plus court contenu', () => {
    const avecCourt = [...items, { id: 'f', name: 'Brochettes' }];
    expect(associerPhotos(['brochettes.jpg'], avecCourt)).toEqual([
      { fichier: 'brochettes.jpg', itemId: 'f' },
    ]);
  });
});
