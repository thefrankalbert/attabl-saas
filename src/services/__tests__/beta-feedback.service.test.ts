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
  const input = {
    prenom: 'Awa',
    typeCommerce: 'restaurant',
    appareil: 'iphone',
    typeRetour: 'idee',
    ecran: undefined,
    description: 'Ajouter une photo pour chaque plat.',
    gravite: 'mineur',
    recontact: false,
    whatsapp: undefined,
  } as const;

  it('insere les colonnes snake_case, null pour les champs absents', async () => {
    const insert = vi.fn().mockResolvedValue({ error: null });
    const { client, from } = clientFor({ insert });
    await createBetaFeedbackService(client).create({ ...input });
    expect(from).toHaveBeenCalledWith('beta_feedback');
    expect(insert).toHaveBeenCalledWith({
      prenom: 'Awa',
      type_commerce: 'restaurant',
      appareil: 'iphone',
      type_retour: 'idee',
      ecran: null,
      description: 'Ajouter une photo pour chaque plat.',
      gravite: 'mineur',
      recontact: false,
      whatsapp: null,
    });
  });

  it('leve INTERNAL quand la base refuse', async () => {
    const insert = vi.fn().mockResolvedValue({ error: { code: '23514', message: 'check' } });
    const { client } = clientFor({ insert });
    await expect(createBetaFeedbackService(client).create({ ...input })).rejects.toMatchObject({
      code: 'INTERNAL',
    });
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
