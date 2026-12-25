/**
 * Lecture de l'etat d'onboarding (reprise apres deconnexion).
 *
 * Verrouille: les DEFAUTS DE LA BASE (XAF, Cameroun) ne sont jamais proposes
 * comme un choix du restaurateur tant qu'il n'a pas fini; le brouillon gagne
 * toujours; une lecture ratee ne se deguise pas en "aucune progression".
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

const tenantResult: { data: unknown; error: unknown } = { data: null, error: null };
const progressResult: { data: unknown; error: unknown } = { data: null, error: null };

// Veille lot 1 bis: la ligne `tenants` est lue par le client recu (session),
// plus en service_role. Le mock leve si le service_role est encore instancie.
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => {
    throw new Error('service_role interdit dans getOnboardingState');
  },
}));

import { getOnboardingState } from '../onboarding.state';
import { ServiceError } from '../errors';

function userClient(): SupabaseClient {
  return {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => (table === 'tenants' ? tenantResult : progressResult),
        }),
      }),
    }),
  } as unknown as SupabaseClient;
}

function tenant(over: Record<string, unknown> = {}) {
  return {
    id: 't1',
    slug: 'chez-amadou',
    name: 'Chez Amadou',
    establishment_type: 'restaurant',
    address: null,
    city: null,
    // Valeurs par defaut de la colonne en base, PAS un choix du restaurateur.
    country: 'Cameroun',
    currency: 'XAF',
    phone: null,
    table_count: 10,
    logo_url: null,
    primary_color: '#C5A065',
    secondary_color: '#000000',
    description: null,
    default_locale: 'fr-FR',
    establishment_details: {},
    onboarding_completed: false,
    ...over,
  };
}

beforeEach(() => {
  tenantResult.data = tenant();
  tenantResult.error = null;
  progressResult.data = null;
  progressResult.error = null;
});

describe('getOnboardingState', () => {
  it('ne propose ni pays ni devise a un nouveau restaurant, et surtout pas les defauts de la base', async () => {
    const s = await getOnboardingState(userClient(), 't1');
    expect(s.data.currency).toBe('');
    expect(s.data.country).toBe('');
    expect(s.step).toBe(0);
    expect(s.completed).toBe(false);
  });

  it('annonce un abonnement requis seulement pour un gel trial_expired (P-05)', async () => {
    tenantResult.data = tenant({ subscription_status: 'frozen', freeze_reason: 'trial_expired' });
    expect((await getOnboardingState(userClient(), 't1')).needsSubscription).toBe(true);
  });

  it('temoin: essai en cours, ou autre cause de gel, ne declenche pas le message', async () => {
    for (const over of [
      { subscription_status: 'trial', freeze_reason: null },
      { subscription_status: 'frozen', freeze_reason: 'dispute' },
      {},
    ]) {
      tenantResult.data = tenant(over);
      expect((await getOnboardingState(userClient(), 't1')).needsSubscription).toBe(false);
    }
  });

  it('garde le choix enregistre dans le brouillon', async () => {
    progressResult.data = {
      step: 1,
      completed: false,
      draft: { currency: 'XAF', country: 'Tchad' },
    };
    const s = await getOnboardingState(userClient(), 't1');
    expect(s.data.currency).toBe('XAF');
    expect(s.data.country).toBe('Tchad');
    expect(s.step).toBe(1);
  });

  it('ancien brouillon "Burkina Faso" jamais confirme: redemande, le reste est garde', async () => {
    progressResult.data = {
      step: 4,
      completed: false,
      draft: {
        country: 'Burkina Faso',
        currency: 'XOF',
        city: 'Douala',
        menuItems: [{ name: 'Ndole' }],
      },
    };
    const { data } = await getOnboardingState(userClient(), 't1');
    expect(data).toMatchObject({
      country: '',
      currency: '',
      city: 'Douala',
      menuItems: [{ name: 'Ndole' }],
    });
  });

  it.each([
    // [pays, devise, confirme] -> [pays, devise]
    ['Burkina Faso', 'XOF', true, 'Burkina Faso', 'XOF'],
    ['Burkina Faso', 'EUR', undefined, '', 'EUR'],
    ['cameroun', 'XOF', undefined, 'Cameroun', 'XAF'],
    ["Cote d'Ivoire", 'XOF', undefined, "C\u00f4te d'Ivoire", 'XOF'],
    ['Mauritanie', 'XOF', undefined, 'Mauritanie', ''],
    ['Mali', 'XOF', undefined, 'Mali', 'XOF'],
    ['Congo', 'XAF', undefined, 'Congo', 'XAF'],
    ['Congo Brazzaville', 'XOF', undefined, 'Congo-Brazzaville', 'XAF'],
    ['Cameroun', 'XOF', true, 'Cameroun', 'XOF'],
  ])('brouillon %s / %s (confirme: %s) -> %s / %s', async (country, currency, ok, pays, devise) => {
    progressResult.data = {
      step: 1,
      completed: false,
      draft: { country, currency, countryConfirmed: ok },
    };
    const { data } = await getOnboardingState(userClient(), 't1');
    expect([data.country, data.currency]).toEqual([pays, devise]);
  });

  it.each([
    ['Burkina Faso', 'XOF'],
    ['Cameroun', 'XOF'],
  ])(
    'ancien brouillon de la console (%s, %s): garde, la devise du restaurant le prouve',
    async (country, currency) => {
      tenantResult.data = tenant({ country, currency });
      progressResult.data = { step: 1, completed: false, draft: { country, currency } };
      expect((await getOnboardingState(userClient(), 't1')).data).toMatchObject({
        country,
        currency,
      });
    },
  );

  it('client cree par la console: etape 1 mais position d accueil transmise a l ecran', async () => {
    progressResult.data = {
      step: 1,
      completed: false,
      draft: { country: 'Cameroun', currency: 'XAF', _phase: 0, _subScreen: 0 },
    };
    const s = await getOnboardingState(userClient(), 't1');
    // L'ecran reprend a _phase/_subScreen quand ils existent (use-onboarding).
    expect(s.data).toMatchObject({
      _phase: 0,
      _subScreen: 0,
      country: 'Cameroun',
      currency: 'XAF',
    });
  });

  it('rend les colonnes telles quelles une fois l onboarding fini', async () => {
    tenantResult.data = tenant({ onboarding_completed: true, currency: 'EUR', country: 'France' });
    const s = await getOnboardingState(userClient(), 't1');
    expect(s.completed).toBe(true);
    expect(s.data.currency).toBe('EUR');
    expect(s.data.country).toBe('France');
  });

  it('restaure la langue et les details du type depuis le restaurant', async () => {
    tenantResult.data = tenant({
      default_locale: 'en-US',
      establishment_details: { starRating: 3, hasRestaurant: true },
    });
    const s = await getOnboardingState(userClient(), 't1');
    expect(s.data.language).toBe('en-US');
    expect(s.data.starRating).toBe(3);
    expect(s.data.hasRestaurant).toBe(true);
  });

  it('le brouillon gagne sur les colonnes, champ par champ', async () => {
    tenantResult.data = tenant({ logo_url: 'https://x/old.png' });
    progressResult.data = {
      step: 3,
      completed: false,
      draft: { logoUrl: 'https://x/new.png', tenantName: 'Nouveau nom', _phase: 1, _subScreen: 1 },
    };
    const s = await getOnboardingState(userClient(), 't1');
    expect(s.data.logoUrl).toBe('https://x/new.png');
    expect(s.tenantName).toBe('Nouveau nom');
  });

  it('echoue au lieu de rendre un formulaire vide quand la progression est illisible', async () => {
    // Un formulaire vide serait auto-sauvegarde par-dessus le vrai brouillon.
    progressResult.error = { message: 'timeout' };
    await expect(getOnboardingState(userClient(), 't1')).rejects.toBeInstanceOf(ServiceError);
  });

  it('echoue sur un restaurant introuvable ou illisible', async () => {
    tenantResult.data = null;
    await expect(getOnboardingState(userClient(), 't1')).rejects.toBeInstanceOf(ServiceError);
    tenantResult.error = { message: 'timeout' };
    await expect(getOnboardingState(userClient(), 't1')).rejects.toBeInstanceOf(ServiceError);
  });
});

describe('getOnboardingState - une seule source pour "fini"', () => {
  it('suit le drapeau du restaurant, pas la ligne de progression', () => {
    // Deux sources divergentes renvoyaient l'utilisateur en boucle entre
    // l'onboarding et la fenetre "reprendre".
    tenantResult.data = tenant({ onboarding_completed: false });
    progressResult.data = { step: 5, completed: true, draft: null };
    return getOnboardingState(userClient(), 't1').then((s) => expect(s.completed).toBe(false));
  });
});

describe('getOnboardingState: taille de l equipe (lot 4 B)', () => {
  it('restaurant fini avec taille_equipe 8+: teamSize rendu', async () => {
    tenantResult.data = tenant({ onboarding_completed: true, taille_equipe: '8+' });
    expect((await getOnboardingState(userClient(), 't1')).data.teamSize).toBe('8+');
  });

  it('temoin negatif: null, teamSize absent', async () => {
    tenantResult.data = tenant({ taille_equipe: null });
    expect(await getOnboardingState(userClient(), 't1')).toHaveProperty('data');
    expect((await getOnboardingState(userClient(), 't1')).data).not.toHaveProperty('teamSize');
  });

  it('valeur illisible: ignoree, sans exception', async () => {
    tenantResult.data = tenant({ taille_equipe: 'x' });
    const s = await getOnboardingState(userClient(), 't1');
    expect(s.data).not.toHaveProperty('teamSize');
  });

  it('brouillon invalide: teamSize et type hors liste ignores, la valeur en base reste', async () => {
    tenantResult.data = tenant({ taille_equipe: '8+', establishment_type: 'bar' });
    progressResult.data = {
      step: 2,
      completed: false,
      draft: { teamSize: '99', establishmentType: 'constructor' },
    };
    const s = await getOnboardingState(userClient(), 't1');
    expect(s.data.teamSize).toBe('8+');
    expect(s.data.establishmentType).toBe('bar');
  });

  it('temoin positif: un brouillon valide gagne toujours sur la base', async () => {
    tenantResult.data = tenant({ taille_equipe: '8+', establishment_type: 'bar' });
    progressResult.data = {
      step: 2,
      completed: false,
      draft: { teamSize: '3-7', establishmentType: 'cafe' },
    };
    const s = await getOnboardingState(userClient(), 't1');
    expect(s.data.teamSize).toBe('3-7');
    expect(s.data.establishmentType).toBe('cafe');
  });
});
