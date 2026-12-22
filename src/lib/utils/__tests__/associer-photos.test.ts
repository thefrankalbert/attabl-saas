import { describe, expect, it } from 'vitest';
import {
  associerPhotos,
  carteParCategorie,
  libellesArticles,
  normaliserFichier,
  normaliserNom,
} from '../associer-photos';

const items = [
  { id: 'a', name: 'Poulet yassa' },
  { id: 'b', name: 'Tô sauce gombo' },
  { id: 'c', name: 'Brochettes de viande' },
  { id: 'd', name: 'Brochettes de poisson' },
  { id: 'e', name: 'Jus de bissap' },
];

describe('normaliserNom', () => {
  it('sans extension, accents, casse ni separateurs', () => {
    expect(normaliserFichier('Tô_sauce-GOMBO.JPG')).toBe('to sauce gombo');
    expect(normaliserFichier('  jus   de bissap (2).webp')).toBe('jus de bissap 2');
  });

  it("nom d'article : le point reste", () => {
    expect(normaliserNom('Castel 0.65')).toBe('castel 0 65');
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

  it('oe et ae : "Boeuf" retrouve "Bœuf bourguignon"', () => {
    expect(
      associerPhotos(['boeuf-bourguignon.jpg'], [{ id: 'b', name: 'Bœuf bourguignon' }])[0].itemId,
    ).toBe('b');
  });

  it("le point d'un nom d'article n'est pas une extension", () => {
    const items = [
      { id: 'g', name: 'Castel 0.65' },
      { id: 'p', name: 'Castel 0.33' },
    ];
    expect(
      associerPhotos(['castel-0-65.jpg', 'Castel 0.33.png'], items).map((a) => a.itemId),
    ).toEqual(['g', 'p']);
  });
});

describe('libellesArticles', () => {
  it('meme nom : categorie ajoutee ; nom unique : inchange', () => {
    expect(
      libellesArticles([
        { id: 'x', name: 'Riz gras', category: { name: 'Midi' } },
        { id: 'y', name: 'Riz gras', category: { name: 'Soir' } },
        { id: 'z', name: 'Bissap', category: { name: 'Boissons' } },
      ]).map((i) => i.label),
    ).toEqual(['Riz gras (Midi)', 'Riz gras (Soir)', 'Bissap']);
  });

  it('meme nom et meme categorie : la carte departage', () => {
    expect(
      libellesArticles([
        { id: 'x', name: 'Riz gras', category: { name: 'Plats' }, menu: 'Midi' },
        { id: 'y', name: 'Riz gras', category: { name: 'Plats' }, menu: 'Soir' },
      ]).map((i) => i.label),
    ).toEqual(['Riz gras (Plats, Midi)', 'Riz gras (Plats, Soir)']);
  });
});

describe('carteParCategorie', () => {
  it('carte et sous-cartes de toute profondeur ; categorie sans carte absente', () => {
    const carte = carteParCategorie(
      [
        {
          id: 'm1',
          name: 'Midi',
          children: [{ id: 'm2', name: 'Vins', children: [{ id: 'm3', name: 'Rouges' }] }],
        },
      ],
      [
        { id: 'c1', menu_id: 'm1' },
        { id: 'c2', menu_id: 'm3' },
        { id: 'c3', menu_id: null },
        { id: 'c4', menu_id: 'autre' },
      ],
    );
    expect([...carte.entries()]).toEqual([
      ['c1', 'Midi'],
      ['c2', 'Rouges'],
    ]);
  });
});
