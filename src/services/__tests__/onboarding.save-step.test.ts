import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { saveOnboardingStep } from '../onboarding.save-step';
import { ServiceError } from '../errors';

function client(progressError: unknown): SupabaseClient {
  return {
    from: (table: string) => ({
      update: () => ({ eq: async () => ({ error: null }) }),
      upsert: async () => ({ error: table === 'onboarding_progress' ? progressError : null }),
    }),
  } as unknown as SupabaseClient;
}

describe('saveOnboardingStep', () => {
  it('leve quand le brouillon ne s enregistre pas', async () => {
    // Le brouillon EST le point de reprise: avalee, cette erreur faisait
    // afficher "enregistre" alors que rien n etait garde.
    await expect(
      saveOnboardingStep(client({ message: 'refus' }), 't1', 4, {}, { menuItems: [] }),
    ).rejects.toBeInstanceOf(ServiceError);
  });

  it('reussit quand le brouillon s enregistre', async () => {
    await expect(saveOnboardingStep(client(null), 't1', 4, {}, { menuItems: [] })).resolves.toEqual(
      { rejectedFields: [] },
    );
  });
});

describe('saveOnboardingStep: validation par etape (B10, B59)', () => {
  function recordingClient() {
    const updates: Record<string, unknown>[] = [];
    const supabase = {
      from: () => ({
        update: (payload: Record<string, unknown>) => {
          updates.push(payload);
          return { eq: async () => ({ error: null }) };
        },
        upsert: async () => ({ error: null }),
      }),
    } as unknown as SupabaseClient;
    return { supabase, updates };
  }

  const LOGO = 'https://abc.supabase.co/storage/v1/object/public/logos/t1/logo.png';

  it.each([
    ['couleur non hexa', 3, { primaryColor: 'red' }],
    ['description sans limite', 3, { description: 'x'.repeat(501) }],
    ['type d etablissement inconnu', 1, { establishmentType: 'casino' }],
    ['nom trop long', 1, { tenantName: 'n'.repeat(201) }],
    ['nombre de tables hors bornes', 1, { tableCount: 100000 }],
  ])('refuse %s sans rien ecrire', async (_cas, step, data) => {
    const { supabase, updates } = recordingClient();
    await expect(saveOnboardingStep(supabase, 't1', step, data)).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(updates).toHaveLength(0);
  });

  it('etape 1: le fuseau suit le pays dans la MEME ecriture', async () => {
    const { supabase, updates } = recordingClient();
    await saveOnboardingStep(supabase, 't1', 1, { country: 'Burkina Faso' });

    expect(updates[0]).toMatchObject({ country: 'Burkina Faso', timezone: 'Africa/Ouagadougou' });
  });

  it('etape 1, pays pas encore choisi: ni pays ni fuseau ecrits', async () => {
    const { supabase, updates } = recordingClient();
    await saveOnboardingStep(supabase, 't1', 1, { country: '', city: 'Douala' });

    expect(updates[0]).toMatchObject({ city: 'Douala' });
    expect(updates[0]).not.toHaveProperty('country');
    expect(updates[0]).not.toHaveProperty('timezone');
  });

  it('etape 1 sans pays: le fuseau n est pas ecrit (temoin)', async () => {
    const { supabase, updates } = recordingClient();
    await saveOnboardingStep(supabase, 't1', 1, { city: 'Ouagadougou' });

    expect(updates[0]).not.toHaveProperty('timezone');
  });

  it('ecrit les valeurs validees de l etape 3 (couleur courte developpee)', async () => {
    const { supabase, updates } = recordingClient();
    await saveOnboardingStep(supabase, 't1', 3, {
      logoUrl: LOGO,
      primaryColor: '#c0f',
      secondaryColor: '#000000',
      description: 'Grillades',
    });
    expect(updates[0]).toEqual({
      logo_url: LOGO,
      primary_color: '#CC00FF',
      secondary_color: '#000000',
      description: 'Grillades',
    });
  });

  // Un logo refuse ne doit pas faire perdre les autres champs de l'etape.
  it('logo refuse: jamais ecrit, signale, et le reste est enregistre', async () => {
    const { supabase, updates } = recordingClient();
    const data = { logoUrl: 'https://evil.example/x.png', description: 'Grillades' };

    await expect(saveOnboardingStep(supabase, 't1', 3, data, data)).resolves.toEqual({
      rejectedFields: ['logoUrl'],
    });
    // JSON: les cles undefined ne partent pas, comme avec supabase-js.
    expect(JSON.parse(JSON.stringify(updates[0]))).toEqual({ description: 'Grillades' });
  });

  it('logo refuse: le brouillon ne le garde pas non plus', async () => {
    const drafts: unknown[] = [];
    const supabase = {
      from: () => ({
        update: () => ({ eq: async () => ({ error: null }) }),
        upsert: async (row: { draft?: unknown }) => {
          drafts.push(row.draft);
          return { error: null };
        },
      }),
    } as unknown as SupabaseClient;
    const data = { logoUrl: 'https://evil.example/x.png', description: 'Grillades' };

    await saveOnboardingStep(supabase, 't1', 3, data, data);

    expect(JSON.parse(JSON.stringify(drafts[0]))).toEqual({ description: 'Grillades' });
  });

  it('accepte un logo vide (pas de logo)', async () => {
    const { supabase, updates } = recordingClient();
    await saveOnboardingStep(supabase, 't1', 3, { logoUrl: '' });
    expect(updates[0]).toMatchObject({ logo_url: '' });
  });
});

describe('saveOnboardingStep: taille de l equipe (lot 4 B)', () => {
  function recordingClient() {
    const updates: Record<string, unknown>[] = [];
    const supabase = {
      from: () => ({
        update: (payload: Record<string, unknown>) => {
          updates.push(payload);
          return { eq: async () => ({ error: null }) };
        },
        upsert: async () => ({ error: null }),
      }),
    } as unknown as SupabaseClient;
    return { supabase, updates };
  }

  it('etape 1 avec teamSize: l ecriture porte taille_equipe', async () => {
    const { supabase, updates } = recordingClient();
    await saveOnboardingStep(supabase, 't1', 1, { teamSize: '3-7' });
    expect(updates[0]).toMatchObject({ taille_equipe: '3-7' });
  });

  it('temoin negatif: sans teamSize, la cle est absente (une reponse donnee n est pas effacee)', async () => {
    const { supabase, updates } = recordingClient();
    await saveOnboardingStep(supabase, 't1', 1, { city: 'Ouagadougou' });
    expect(updates[0]).not.toHaveProperty('taille_equipe');
  });

  it('teamSize hors liste: refuse sans rien ecrire', async () => {
    const { supabase, updates } = recordingClient();
    const horsListe = { teamSize: '10' } as unknown as Parameters<typeof saveOnboardingStep>[3];
    await expect(saveOnboardingStep(supabase, 't1', 1, horsListe)).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(updates).toHaveLength(0);
  });

  it.each(['street', 'bakery', 'dark_kitchen'])('accepte le nouveau type %s', async (type) => {
    const { supabase, updates } = recordingClient();
    await saveOnboardingStep(supabase, 't1', 1, { establishmentType: type });
    expect(updates[0]).toMatchObject({ establishment_type: type });
  });
});
