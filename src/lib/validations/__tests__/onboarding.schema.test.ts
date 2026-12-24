import { describe, it, expect } from 'vitest';
import {
  onboardingSaveSchema,
  onboardingCompleteSchema,
  readOnboardingSiteParam,
  ONBOARDING_DRAFT_MAX_CHARS,
} from '../onboarding.schema';

describe('onboardingSaveSchema', () => {
  it('should accept valid save data', () => {
    const result = onboardingSaveSchema.safeParse({
      step: 1,
      data: { establishmentType: 'restaurant' },
    });
    expect(result.success).toBe(true);
  });

  it('should reject step below 1', () => {
    const result = onboardingSaveSchema.safeParse({
      step: 0,
      data: {},
    });
    expect(result.success).toBe(false);
  });

  it('should reject step above 6', () => {
    const result = onboardingSaveSchema.safeParse({
      step: 7,
      data: {},
    });
    expect(result.success).toBe(false);
  });

  it('should accept step 6', () => {
    const result = onboardingSaveSchema.safeParse({
      step: 6,
      data: {},
    });
    expect(result.success).toBe(true);
  });

  it('should reject non-integer step', () => {
    const result = onboardingSaveSchema.safeParse({
      step: 1.5,
      data: {},
    });
    expect(result.success).toBe(false);
  });

  it('B59: refuse un brouillon trop volumineux', () => {
    const result = onboardingSaveSchema.safeParse({
      step: 4,
      data: { menuOption: 'x'.repeat(ONBOARDING_DRAFT_MAX_CHARS) },
    });
    expect(result.success).toBe(false);
  });

  it('should accept empty data object', () => {
    const result = onboardingSaveSchema.safeParse({
      step: 2,
      data: {},
    });
    expect(result.success).toBe(true);
  });

  it('should accept data with various fields', () => {
    const result = onboardingSaveSchema.safeParse({
      step: 1,
      data: {
        establishmentType: 'hotel',
        address: '123 Rue Test',
        city: 'Paris',
        tableCount: 20,
      },
    });
    expect(result.success).toBe(true);
  });
});

/** Le pays et la devise sont obligatoires : chaque essai ne parle que de son champ. */
const parseLaunch = (body: { data: Record<string, unknown> }) =>
  onboardingCompleteSchema.safeParse({
    data: { country: 'Burkina Faso', currency: 'XOF', ...body.data },
  });

describe('onboardingCompleteSchema', () => {
  it('should accept valid complete data with all fields', () => {
    const result = parseLaunch({
      data: {
        establishmentType: 'restaurant',
        address: '123 Rue du Menu',
        city: "N'Djamena",
        country: 'Tchad',
        phone: '+23512345678',
        tableCount: 10,
        logoUrl: 'https://abc.supabase.co/storage/v1/object/public/logos/t1/logo.png',
        primaryColor: '#CCFF00',
        secondaryColor: '#000000',
        description: 'Un restaurant test',
        tenantSlug: 'mon-restaurant',
        menuItems: [
          { name: 'Pizza', price: 5000, category: 'Plats' },
          { name: 'Salade', price: 3000 },
        ],
      },
    });
    expect(result.success).toBe(true);
  });

  it('defaut 6 : places par table plafonnees a 20, comme Reglages > Tables', () => {
    const zone = (defaultCapacity: number) => ({
      data: {
        tableConfigMode: 'complete',
        tableZones: [{ name: 'Salle', prefix: 'SAL', tableCount: 4, defaultCapacity }],
      },
    });
    expect(parseLaunch(zone(20)).success).toBe(true);
    expect(parseLaunch(zone(21)).success).toBe(false);
    expect(parseLaunch(zone(0)).success).toBe(false);
  });

  it('should accept minimal data (only country and currency)', () => {
    const result = parseLaunch({
      data: {},
    });
    expect(result.success).toBe(true);
  });

  it('B27: stores a 3-digit hex color as #RRGGBB', () => {
    const result = parseLaunch({
      data: { primaryColor: '#c0f', secondaryColor: '#000' },
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.data.primaryColor).toBe('#CC00FF');
      expect(result.data.data.secondaryColor).toBe('#000000');
    }
  });

  it('should reject invalid hex color', () => {
    const result = parseLaunch({
      data: { primaryColor: 'not-a-color' },
    });
    expect(result.success).toBe(false);
  });

  it('should reject tableCount exceeding 500', () => {
    const result = parseLaunch({
      data: { tableCount: 501 },
    });
    expect(result.success).toBe(false);
  });

  it('should reject negative tableCount', () => {
    const result = parseLaunch({
      data: { tableCount: -1 },
    });
    expect(result.success).toBe(false);
  });

  it('should reject more than 50 menu items', () => {
    const items = Array.from({ length: 51 }, (_, i) => ({ name: `Item ${i}`, price: 100 }));
    const result = parseLaunch({
      data: { menuItems: items },
    });
    expect(result.success).toBe(false);
  });

  it('should accept empty logoUrl string', () => {
    const result = parseLaunch({
      data: { logoUrl: '' },
    });
    expect(result.success).toBe(true);
  });

  it('B26: refuse un logo qui n est pas une image de l application', () => {
    for (const logoUrl of ['not-a-url', 'https://evil.example/logo.png', 'javascript:alert(1)']) {
      const result = parseLaunch({ data: { logoUrl } });
      expect(result.success).toBe(false);
    }
  });

  it('B61: refuse un prix au-dela de la colonne numeric(10,2)', () => {
    const ok = parseLaunch({
      data: { menuItems: [{ name: 'Plat', price: 99_999_999 }] },
    });
    const ko = parseLaunch({
      data: { menuItems: [{ name: 'Plat', price: 100_000_000 }] },
    });
    expect(ok.success).toBe(true);
    expect(ko.success).toBe(false);
  });

  it('B28: refuse un prefixe de zone vide, avec espace ou en minuscules', () => {
    const zone = (prefix: string) => ({
      data: { tableZones: [{ name: 'Salle', prefix, tableCount: 5 }] },
    });
    expect(parseLaunch(zone('SAL')).success).toBe(true);
    for (const prefix of ['', ' ', 'S L', 'sal']) {
      expect(parseLaunch(zone(prefix)).success).toBe(false);
    }
  });

  it('should reject missing data wrapper', () => {
    const result = onboardingCompleteSchema.safeParse({
      establishmentType: 'restaurant',
    });
    expect(result.success).toBe(false);
  });
});

describe('devise acceptee a la fin de l onboarding', () => {
  // Le selecteur proposait NEUF devises (dont GBP, MAD, TND, CAD, CHF) alors
  // que la couche monetaire n'en connait que quatre. Et ce schema acceptait
  // n'importe quelle chaine de 10 caracteres. Une devise inconnue ne fait PAS
  // echouer l'application: money.ts retombe en silence sur la devise par
  // defaut, donc un montant a 2 decimales - ou 3 pour le dinar tunisien -
  // aurait ete calcule comme une devise sans decimale. Le refus doit donc
  // venir d'ici, a l'entree.
  const base = { data: { tenantName: 'Chez Amadou' } };

  it.each(['XAF', 'XOF', 'EUR', 'USD'])('accepte %s, que money.ts sait traiter', (devise) => {
    const r = parseLaunch({ data: { ...base.data, currency: devise } });
    expect(r.success).toBe(true);
  });

  it.each(['GBP', 'MAD', 'TND', 'CAD', 'CHF'])(
    'refuse %s, que money.ts calculerait faux en silence',
    (devise) => {
      const r = parseLaunch({ data: { ...base.data, currency: devise } });
      expect(r.success).toBe(false);
    },
  );

  it.each([undefined, ''])('est obligatoire : %j refuse (la base gardait XAF)', (currency) => {
    const r = parseLaunch({ data: { ...base.data, currency } });
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => i.path.join('.'))).toEqual(['data.currency']);
  });
});

describe('pays obligatoire au lancement (2026-12-24)', () => {
  it.each([undefined, '', '   '])('%j est refuse', (country) => {
    const r = parseLaunch({ data: { country } });
    expect(r.error?.issues.map((i) => i.path.join('.'))).toEqual(['data.country']);
  });

  it('un pays hors liste passe', () => {
    expect(parseLaunch({ data: { country: 'Mali' } }).success).toBe(true);
  });

  it('la sauvegarde du brouillon accepte un pays pas encore choisi', () => {
    expect(onboardingSaveSchema.safeParse({ step: 1, data: { country: '' } }).success).toBe(true);
  });
});

describe('onboardingCompleteSchema - champs qui etaient perdus (2026-11-08)', () => {
  it('accepte le type "other", propose par l ecran de choix du type', () => {
    // Choisir "Autre" faisait echouer le lancement en "Validation failed".
    const r = parseLaunch({ data: { establishmentType: 'other' } });
    expect(r.success).toBe(true);
  });

  it('garde les details propres au type au lieu de les retirer en silence', () => {
    const r = parseLaunch({
      data: { establishmentType: 'hotel', starRating: 4, hasRestaurant: true, totalCapacity: 80 },
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.data.starRating).toBe(4);
      expect(r.data.data.hasRestaurant).toBe(true);
      expect(r.data.data.totalCapacity).toBe(80);
    }
  });

  it('refuse des details hors bornes (6 etoiles)', () => {
    const r = parseLaunch({ data: { starRating: 6 } });
    expect(r.success).toBe(false);
  });

  it('garde le choix du QR', () => {
    const r = parseLaunch({
      data: { qrTemplate: 'carte', qrStyle: 'branded', qrCta: 'Commandez', qrDescription: 'Wifi' },
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.data.qrTemplate).toBe('carte');
      expect(r.data.data.qrStyle).toBe('branded');
    }
  });

  it('ramene un ancien style clair sur fonce (inverse, sombre) au style classique', () => {
    for (const ancien of ['inverted', 'dark']) {
      const r = parseLaunch({ data: { qrStyle: ancien } });
      expect(r.success).toBe(true);
      if (r.success) expect(r.data.data.qrStyle).toBe('classic');
    }
  });

  it('accepte un brouillon ancien (modele "elegant") en le ramenant comme l apercu', () => {
    // Le refuser bloquait le tout dernier bouton du parcours.
    const r = parseLaunch({ data: { qrTemplate: 'elegant' } });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.data.qrTemplate).toBe('chevalet');
  });

  it('ramene un modele ou un style inconnus sur les valeurs par defaut', () => {
    const r = parseLaunch({
      data: { qrTemplate: 'inconnu', qrStyle: 'fluo' },
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.data.qrTemplate).toBe('minimal');
      expect(r.data.data.qrStyle).toBe('branded');
    }
  });

  it('refuse toujours un modele qui n est pas une chaine', () => {
    const r = parseLaunch({ data: { qrTemplate: 3 } });
    expect(r.success).toBe(false);
  });
});

describe('readOnboardingSiteParam', () => {
  it('rend null sans parametre', () => {
    expect(readOnboardingSiteParam('http://x/api/onboarding/state')).toBeNull();
  });

  it('rend le slug valide', () => {
    expect(readOnboardingSiteParam('http://x/api/onboarding/state?site=chez-amadou-2')).toBe(
      'chez-amadou-2',
    );
  });

  it('rend undefined (invalide) pour un slug mal forme', () => {
    expect(readOnboardingSiteParam('http://x/a?site=../etc')).toBeUndefined();
    expect(readOnboardingSiteParam('http://x/a?site=Chez%20Amadou')).toBeUndefined();
  });
});

describe('onboarding: types et taille d equipe (lot 4 B)', () => {
  const base = { establishmentType: 'restaurant' };
  const types = [
    'restaurant',
    'hotel',
    'bar',
    'cafe',
    'fastfood',
    'street',
    'bakery',
    'dark_kitchen',
    'other',
  ];

  it.each(types)('le type %s est accepte au lancement', (type) => {
    const r = parseLaunch({
      data: { ...base, establishmentType: type },
    });
    expect(r.success).toBe(true);
  });

  it('temoin negatif: un type inconnu est refuse', () => {
    expect(parseLaunch({ data: { establishmentType: 'pizzeria' } }).success).toBe(false);
  });

  it.each(['1-2', '3-7', '8+'])('teamSize %s est accepte', (size) => {
    expect(parseLaunch({ data: { teamSize: size } }).success).toBe(true);
  });

  it('teamSize absent est accepte (question non bloquante)', () => {
    expect(parseLaunch({ data: base }).success).toBe(true);
  });

  it.each(['10', '3 a 7', 3])('teamSize %s est refuse', (size) => {
    expect(parseLaunch({ data: { teamSize: size } }).success).toBe(false);
  });
});
