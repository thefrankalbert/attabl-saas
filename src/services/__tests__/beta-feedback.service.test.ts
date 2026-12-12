import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from '@/services/errors';
import { createBetaFeedbackService } from '../beta-feedback.service';

const ID = '3f1b6a52-8f4e-4c1a-9d2e-0a1b2c3d4e5f';

function clientFor(builder: Record<string, unknown>) {
  const from = vi.fn(() => builder);
  return { client: { from } as unknown as SupabaseClient, from };
}

describe('createBetaFeedbackService.create', () => {
  const experience = {
    typeRetour: 'experience',
    noteGlobale: 4,
    fonctionsTestees: ['menu_qr', 'caisse'],
    appareil: 'iphone',
    ceQuiPlait: 'Le menu QR est clair.',
    ceQuiCoince: undefined,
    gravite: undefined,
    ecran: undefined,
    continuer: 'non',
    frein: 'internet',
    avisPrix: 'correct',
    prenom: 'Awa',
    typeCommerce: 'restaurant',
    recontact: false,
    whatsapp: undefined,
  } as const;

  const idee = {
    typeRetour: 'fonctionnalite',
    titre: 'Tickets bilingues',
    description: 'Imprimer chaque ticket en deux langues.',
    importance: 'utile',
    prenom: 'Awa',
    typeCommerce: 'hotel',
    recontact: true,
    whatsapp: '+226 70 00 00 00',
  } as const;

  it('experience : colonnes snake_case d experience, sans titre ni description', async () => {
    const insert = vi.fn().mockResolvedValue({ error: null });
    const { client, from } = clientFor({ insert });
    await createBetaFeedbackService(client).create({
      ...experience,
      fonctionsTestees: ['menu_qr', 'caisse'],
    });
    expect(from).toHaveBeenCalledWith('beta_feedback');
    expect(insert).toHaveBeenCalledWith({
      prenom: 'Awa',
      type_commerce: 'restaurant',
      type_retour: 'experience',
      note_globale: 4,
      fonctions_testees: ['menu_qr', 'caisse'],
      appareil: 'iphone',
      ce_qui_plait: 'Le menu QR est clair.',
      ce_qui_coince: null,
      gravite: null,
      ecran: null,
      continuer: 'non',
      frein: 'internet',
      avis_prix: 'correct',
      recontact: false,
      whatsapp: null,
    });
    const colonnes = Object.keys(insert.mock.calls[0][0]);
    expect(colonnes).not.toContain('titre');
    expect(colonnes).not.toContain('description');
    expect(colonnes).not.toContain('importance');
  });

  it('idee : colonnes d idee, sans note, appareil ni fonctions', async () => {
    const insert = vi.fn().mockResolvedValue({ error: null });
    const { client } = clientFor({ insert });
    await createBetaFeedbackService(client).create({ ...idee });
    expect(insert).toHaveBeenCalledWith({
      prenom: 'Awa',
      type_commerce: 'hotel',
      type_retour: 'fonctionnalite',
      titre: 'Tickets bilingues',
      description: 'Imprimer chaque ticket en deux langues.',
      importance: 'utile',
      recontact: true,
      whatsapp: '+226 70 00 00 00',
    });
    const colonnes = Object.keys(insert.mock.calls[0][0]);
    expect(colonnes).not.toContain('note_globale');
    expect(colonnes).not.toContain('appareil');
    expect(colonnes).not.toContain('fonctions_testees');
    expect(colonnes).not.toContain('continuer');
    expect(colonnes).not.toContain('avis_prix');
  });

  it('leve INTERNAL quand la base refuse', async () => {
    const insert = vi.fn().mockResolvedValue({ error: { code: '23514', message: 'check' } });
    const { client } = clientFor({ insert });
    await expect(
      createBetaFeedbackService(client).create({ ...experience, fonctionsTestees: [] }),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
  });
});

describe('createBetaFeedbackService.list', () => {
  it('lit du plus recent au plus ancien, borne a 2000 lignes', async () => {
    const limit = vi.fn().mockResolvedValue({ data: [{ id: ID }], error: null });
    const order = vi.fn(() => ({ limit }));
    const select = vi.fn(() => ({ order }));
    const { client } = clientFor({ select });
    const rows = await createBetaFeedbackService(client).list();
    expect(rows).toEqual([{ id: ID }]);
    expect(order).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(limit).toHaveBeenCalledWith(2000);
  });

  it('renvoie un tableau vide quand data est null', async () => {
    const limit = vi.fn().mockResolvedValue({ data: null, error: null });
    const { client } = clientFor({ select: () => ({ order: () => ({ limit }) }) });
    expect(await createBetaFeedbackService(client).list()).toEqual([]);
  });

  it('leve INTERNAL quand la lecture echoue', async () => {
    const limit = vi.fn().mockResolvedValue({ data: null, error: { message: 'boom' } });
    const { client } = clientFor({ select: () => ({ order: () => ({ limit }) }) });
    await expect(createBetaFeedbackService(client).list()).rejects.toMatchObject({
      code: 'INTERNAL',
    });
  });
});

describe('createBetaFeedbackService.update', () => {
  function updateClient(result: { error: unknown; count: number | null }) {
    const eq = vi.fn().mockResolvedValue(result);
    const update = vi.fn(() => ({ eq }));
    return { ...clientFor({ update }), update, eq };
  }

  it('n envoie que statut et note_interne, filtre par id, demande le count', async () => {
    const { client, update, eq } = updateClient({ error: null, count: 1 });
    await createBetaFeedbackService(client).update({
      id: ID,
      statut: 'traite',
      noteInterne: 'Corrige',
    });
    expect(update).toHaveBeenCalledWith(
      { statut: 'traite', note_interne: 'Corrige' },
      { count: 'exact' },
    );
    expect(eq).toHaveBeenCalledWith('id', ID);
  });

  it('leve NOT_FOUND quand aucune ligne n est touchee (count 0)', async () => {
    const { client } = updateClient({ error: null, count: 0 });
    const promesse = createBetaFeedbackService(client).update({
      id: ID,
      statut: 'en_cours',
      noteInterne: null,
    });
    await expect(promesse).rejects.toBeInstanceOf(ServiceError);
    await expect(promesse).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('leve INTERNAL sur une erreur PostgREST', async () => {
    const { client } = updateClient({ error: { message: 'boom' }, count: null });
    await expect(
      createBetaFeedbackService(client).update({ id: ID, statut: 'traite', noteInterne: null }),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
  });
});

describe('createBetaFeedbackService : export vers l atelier', () => {
  it('listForExport : les "nouveau" du plus ancien au plus recent, JAMAIS le numero', async () => {
    const limit = vi.fn().mockResolvedValue({ data: [{ id: ID }], error: null });
    const order = vi.fn(() => ({ limit }));
    const eq = vi.fn(() => ({ order }));
    const select = vi.fn<(colonnes: string) => { eq: typeof eq }>(() => ({ eq }));
    const { client } = clientFor({ select });
    const rows = await createBetaFeedbackService(client).listForExport(100);
    expect(rows).toEqual([{ id: ID }]);
    const colonnes = select.mock.calls[0][0];
    expect(colonnes).not.toMatch(/whatsapp|note_interne|statut/);
    // Temoin : les colonnes utiles a la fiche sont bien demandees.
    expect(colonnes).toMatch(/prenom/);
    expect(eq).toHaveBeenCalledWith('statut', 'nouveau');
    expect(order).toHaveBeenCalledWith('created_at', { ascending: true });
    expect(limit).toHaveBeenCalledWith(100);
  });

  it('markExported : passe en cours SEULEMENT ce qui est encore nouveau', async () => {
    const eq = vi.fn().mockResolvedValue({ error: null, count: 1 });
    const inFn = vi.fn(() => ({ eq }));
    const update = vi.fn(() => ({ in: inFn }));
    const { client } = clientFor({ update });
    expect(await createBetaFeedbackService(client).markExported([ID])).toBe(1);
    expect(update).toHaveBeenCalledWith({ statut: 'en_cours' }, { count: 'exact' });
    expect(inFn).toHaveBeenCalledWith('id', [ID]);
    expect(eq).toHaveBeenCalledWith('statut', 'nouveau');
  });

  it('markExported sans id : aucun appel a la base', async () => {
    const update = vi.fn();
    const { client, from } = clientFor({ update });
    expect(await createBetaFeedbackService(client).markExported([])).toBe(0);
    expect(from).not.toHaveBeenCalled();
  });

  it('markExported : erreur PostgREST -> ServiceError INTERNAL', async () => {
    const eq = vi.fn().mockResolvedValue({ error: { message: 'boom' }, count: null });
    const { client } = clientFor({ update: vi.fn(() => ({ in: vi.fn(() => ({ eq })) })) });
    await expect(createBetaFeedbackService(client).markExported([ID])).rejects.toBeInstanceOf(
      ServiceError,
    );
  });
});
