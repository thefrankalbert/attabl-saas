import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ILLUSTRATION_KEYS,
  getCategoryIllustration,
  illustrationSrc,
  matchIllustration,
} from '../category-illustration';
import fr from '@/messages/fr-FR.json';
import en from '@/messages/en-US.json';

describe('illustrations de categorie', () => {
  it('a un fichier et un libelle fr et en pour chaque cle de la bibliotheque', () => {
    for (const key of ILLUSTRATION_KEYS) {
      expect(existsSync(`public${illustrationSrc(key)}`)).toBe(true);
      expect(fr.categories[`art_${key}` as keyof typeof fr.categories]).toBeTruthy();
      expect(en.categories[`art_${key}` as keyof typeof en.categories]).toBeTruthy();
    }
  });

  it.each([
    ['Poissons et fruits de mer', 'fish'],
    ['Plats signature', 'rice'],
    ['Boissons fraîches', 'juice'],
    ['Bissap et gingembre', 'juice'],
    ['Jus naturels', 'juice'],
    ['Gnamakoudji', 'gingembre'],
    ['Ginger beer', 'gingembre'],
    ['Bissap glacé', 'juice'],
    ['Boissons chaudes', 'coffee'],
    ['Grillades', 'skewers'],
    ['Cafés et thés', 'coffee'],
    ['Vins et cocktails', 'wine'],
    ['Attiéké poisson', 'attieke'],
    ['Garba', 'attieke'],
    ['Pâtes', 'pasta'],
    ['Pâtisseries', 'cake'],
    ['Petit-déjeuner', 'breakfast'],
    ['Foutou et sauces', 'foutou'],
    ['Fufu', 'foutou'],
    ['Riz gras', 'rizgras'],
    ['Jollof rice', 'rizgras'],
    ['Poulet yassa', 'yassa'],
    ['Mafé', 'mafe'],
    ['Sauce arachide', 'mafe'],
    ['Ndolé', 'ndole'],
    ['Kédjénou', 'kedjenou'],
    ['Déguè', 'degue'],
    ['Boissons', 'boissons'],
    ['Drinks', 'boissons'],
    ['Beverages', 'boissons'],
    ['Boissons alcoolisées', 'boissons'],
    ['Eaux', 'eau'],
    ['Water', 'eau'],
    ['Sodas', 'soda'],
    ['Boissons gazeuses', 'soda'],
    ['Smoothies', 'smoothie'],
    ['Milkshakes', 'smoothie'],
    ['Tacos', 'tacos'],
    ['Chawarma', 'chawarma'],
    ['Kebabs', 'chawarma'],
    ['Hot-dogs', 'hotdog'],
    ['Pommes frites', 'frites'],
    ['Burger frites', 'burger'],
    ['Sushis', 'sushi'],
    ['Wok', 'wok'],
    ['Cuisine asiatique', 'wok'],
    ['Plats végétariens', 'vegetarien'],
    ['Vegan', 'vegetarien'],
    ['Menu enfant', 'enfant'],
    ['Kids', 'enfant'],
    ['Formules midi', 'formule'],
    ['Plat du jour', 'formule'],
    ['Crêpes et gaufres', 'crepes'],
    ['Waffles', 'crepes'],
    ['Viennoiseries', 'viennoiserie'],
    ['Croissants', 'viennoiserie'],
    ['Fromages', 'fromage'],
    ['Pizza 4 fromages', 'pizza'],
    ['Charcuterie', 'charcuterie'],
    ['Chicha', 'chicha'],
    ['Shisha', 'chicha'],
    ['Entrées', 'starter'],
    ['Salades', 'salad'],
    ['Soupes', 'soup'],
    ['Glaces', 'icecream'],
    ['Bières', 'beer'],
    ['Sandwichs', 'sandwich'],
    ['Steaks', 'steak'],
    ['Poulet braisé', 'chicken'],
    ['Alloco', 'plantain'],
    ['Fruits de mer', 'seafood'],
    ['Sauces', 'sauce'],
    ['Accompagnements', 'plantain'],
    ['Thé glacé', 'tea'],
    ['Café glacé', 'coffee'],
    ['Boissons glacées', 'boissons'],
    ['Boissons sucrées', 'boissons'],
    ['Jus sans sucre', 'juice'],
    ['Sucré', 'cake'],
    ['Thés et infusions', 'tea'],
    ['Thé vert', 'tea'],
    ['Poulet grillé', 'chicken'],
    ['Brochettes de poulet', 'skewers'],
    ['Mixed grill', 'skewers'],
    ['Nems', 'starter'],
  ])('devine %s -> %s', (name, key) => {
    expect(matchIllustration(name)).toBe(key);
  });

  it('donne au moins un nom a chaque illustration de la bibliotheque', () => {
    const reached = new Set(
      [
        'Poissons',
        'Plats',
        'Jus',
        'Gingembre',
        'Boissons chaudes',
        'Grillades',
        'Vins',
        'Attiéké',
        'Pâtes',
        'Desserts',
        'Petit-déjeuner',
        'Foutou',
        'Riz gras',
        'Yassa',
        'Mafé',
        'Ndolé',
        'Kédjénou',
        'Déguè',
        'Boissons',
        'Eaux',
        'Sodas',
        'Smoothies',
        'Tacos',
        'Chawarma',
        'Hot-dog',
        'Frites',
        'Sushi',
        'Wok',
        'Végétarien',
        'Menu enfant',
        'Formules',
        'Crêpes',
        'Viennoiseries',
        'Fromages',
        'Charcuterie',
        'Chicha',
        'Entrées',
        'Salades',
        'Soupes',
        'Pizza',
        'Burgers',
        'Glaces',
        'Sandwichs',
        'Steaks',
        'Poulet',
        'Alloco',
        'Sauces',
        'Thés',
        'Bières',
        'Cocktails',
        'Fruits de mer',
      ].map(matchIllustration),
    );
    for (const key of ILLUSTRATION_KEYS) expect(reached.has(key)).toBe(true);
    for (const key of reached) expect(ILLUSTRATION_KEYS).toContain(key);
    expect(new Set(ILLUSTRATION_KEYS).size).toBe(ILLUSTRATION_KEYS.length);
  });

  it.each([
    'Divers',
    'Menu',
    'Nos spécialités',
    'Promotions',
    'Cadeaux',
    'Watermelon',
    'Justin',
    'Assaisonnements',
    'Menu cinéma',
    'Menu événement',
    'Sodabi',
    'Noix de cola',
    'Chocolat chaud',
    'Eau-de-vie',
    'Arachides grillées',
    'The Classics',
  ])('temoin negatif : %s ne recoit aucune image fausse', (name) => {
    expect(matchIllustration(name)).toBeNull();
  });

  it('garde la photo du restaurant, sauf si une illustration est choisie', () => {
    const photo = { section: 'Desserts', coverUrl: '/photo.jpg' };
    expect(getCategoryIllustration(photo)).toBeNull();
    expect(getCategoryIllustration({ ...photo, icon: 'art:pizza' })).toBe(illustrationSrc('pizza'));
  });
});
