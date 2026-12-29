import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ILLUSTRATION_KEYS,
  getRailIllustrations,
  illustrationSrc,
  matchIllustration,
} from '../category-illustration';
import { deriveCategoryIconKey } from '../CategoryIcon';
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
    ['Entrées', 'salad'],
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
        'Nems',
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
    'Arachides grillées',
    'The Classics',
  ])('temoin negatif : %s ne recoit aucune image fausse', (name) => {
    expect(matchIllustration(name)).toBeNull();
  });

  it('garde la photo du restaurant, sauf si une illustration est choisie', () => {
    const photo = { section: 'Desserts', coverUrl: '/photo.jpg' };
    expect(getRailIllustrations([photo])).toEqual([null]);
    expect(getRailIllustrations([{ ...photo, icon: 'art:pizza' }])).toEqual([
      illustrationSrc('pizza'),
    ]);
  });

  it.each([
    'Apéritifs & Mélanges',
    'Spiritueux',
    'Pour Commencer',
    'Entre Deux Doigts',
    'Snacks',
    'Douceurs',
    'Nos signatures',
    'Mocktails & nectars (sans alcool)',
    'Classiques premium',
    'Whiskies & malts (4 cl)',
    'Vodka & gin (4 cl)',
    'Cognacs & rhums (4 cl)',
    'Service à la bouteille',
    'Tapas du Sahel & à partager',
    'Garnitures supplémentaires',
    'Casse-croûte & street food premium',
    'Douceurs sucrées',
    'Menu Express (déjeuner)',
    "L'Héritage Azalaï",
    "L'Escale Dolce Vita",
    'La Table du Boucher',
    'La Pirogue du Pêcheur',
    'Nos garnitures au choix',
    'Nos douceurs sucrées',
    "Spécialités d'Afrique de l'Ouest",
    'Test',
  ])("%s recoit une image, jamais l'icone couverts", (section) => {
    const [src] = getRailIllustrations([{ section, icon: 'main' }]);
    expect(src).toMatch(/\.webp$/);
    expect(existsSync(`public${src}`)).toBe(true);
  });

  const keys = (...names: string[]) => getRailIllustrations(names.map((section) => ({ section })));
  const srcs = (...names: Parameters<typeof illustrationSrc>[0][]) => names.map(illustrationSrc);

  it('sert la rangee du bar avec des images exactes', () => {
    expect(
      keys(
        'Nos signatures',
        'Mocktails & nectars (sans alcool)',
        'Classiques premium',
        'Whiskies & malts (4 cl)',
        'Vodka & gin (4 cl)',
        'Cognacs & rhums (4 cl)',
        'Service à la bouteille',
      ),
    ).toEqual(srcs('formule', 'juice', 'formule', 'wine', 'wine', 'wine', 'wine'));
    expect(keys('Cocktails', 'Cocktails Signature')).toEqual(srcs('cocktail', 'smoothie'));
  });

  it.each([
    ['Vins italiens', 'wine'],
    ['Italian wines', 'wine'],
    ['Vins du boucher', 'wine'],
    ['Café italien', 'coffee'],
    ['Pizza italienne', 'pizza'],
    ['Soupe du pêcheur', 'soup'],
    ['Boissons & snacks', 'boissons'],
    ['Boissons sans alcool', 'boissons'],
    ['Tequilas', 'wine'],
    ['Digestifs', 'wine'],
    ['Liqueurs', 'wine'],
    ['Alcools', 'wine'],
    ['Eau-de-vie', 'wine'],
    ['Alcool-free drinks', 'boissons'],
    ['Entrecôte', 'steak'],
  ])('garde le produit: %s -> %s', (name, key) => {
    expect(matchIllustration(name)).toBe(key);
  });

  it('donne les samoussas aux entrees a cote des salades, meme avec photo', () => {
    expect(keys('Entrées', 'Salades')).toEqual(srcs('starter', 'salad'));
    expect(
      getRailIllustrations([
        { section: 'Entrées' },
        { section: 'Salades', coverUrl: '/photo.jpg' },
      ]),
    ).toEqual([illustrationSrc('starter'), null]);
    expect(keys('Entrées', 'Pour Commencer')).toEqual(srcs('salad', 'starter'));
  });

  it('sert les 24 categories du Radisson, sans couverts ni image d un autre produit', () => {
    const radisson = [
      ['Entrées', 'salad'],
      ['Pour Commencer', 'starter'],
      ['Snacks', 'chawarma'],
      ['Cocktails Alcoolisés', 'cocktail'],
      ['Plats', 'rice'],
      ['Cocktails Sans Alcool', 'smoothie'],
      ['Plats Principaux', 'yassa'],
      ['Boissons Chaudes', 'coffee'],
      ['Plats Africains', 'mafe'],
      ['Pasta', 'pasta'],
      ['Sodas', 'soda'],
      ['Pizza au Four à Sole', 'pizza'],
      ['Nos Pâtes', 'pasta'],
      ['Jus Frais & Eaux', 'juice'],
      ['Plat Végétarien', 'vegetarien'],
      ['Douceurs', 'cake'],
      ['Bières', 'beer'],
      ['Nos accompagnements', 'plantain'],
      ['Apéritifs & Mélanges', 'cocktail'],
      ['Douceurs & Desserts', 'crepes'],
      ['Spiritueux', 'wine'],
      ['Entre Deux Doigts', 'sandwich'],
      ['Vins', 'wine'],
      ['Nos Hamburgers', 'burger'],
    ] as const;
    expect(keys(...radisson.map(([name]) => name))).toEqual(
      srcs(...radisson.map(([, key]) => key)),
    );
  });

  it('ne prend pas une entrecote pour une entree', () => {
    expect(deriveCategoryIconKey('Entrecôte')).toBe('main');
    expect(deriveCategoryIconKey('Entrées')).toBe('starter');
  });

  it('garde l icone choisie pour un nom inconnu, jamais les couverts', () => {
    const src = (icon: string) => getRailIllustrations([{ section: 'Divers', icon }])[0];
    expect(src('Star')).toBeNull();
    for (const icon of ['main', 'UtensilsCrossed', 'Utensils', 'inconnue']) {
      expect(src(icon)).toBe(illustrationSrc('formule'));
    }
  });

  it.each([
    [['Plats', 'Plats Principaux', 'Plats Africains', 'Cocktails', 'Cocktails Signature']],
    [['Entrées', 'Salades', 'Pour Commencer', 'Snacks', 'Entre Deux Doigts', 'Douceurs']],
    [['Garnitures supplémentaires', 'Accompagnements', 'Desserts', 'Nos douceurs sucrées']],
  ])('ne repete aucune image sur la rangee %j', (names) => {
    expect(new Set(keys(...names)).size).toBe(names.length);
  });

  it("sert d'abord le nom le plus precis, et respecte le choix du restaurant", () => {
    expect(
      getRailIllustrations([
        { section: 'Entrées' },
        { section: 'Salades' },
        { section: 'Plats' },
        { section: 'Du chef', icon: 'art:rice' },
      ]),
    ).toEqual((['starter', 'salad', 'yassa', 'rice'] as const).map(illustrationSrc));
  });
});
