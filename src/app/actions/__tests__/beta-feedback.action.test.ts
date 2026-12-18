import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuthError } from '@/lib/auth/get-session';
import type { Fonction } from '@/lib/validations/beta-feedback.schema';

const { check, insert, requireSuperAdmin, loggerError, updateSpy, requete } = vi.hoisted(() => ({
  requete: { cookie: '' },
  check: vi.fn(),
  insert: vi.fn(),
  requireSuperAdmin: vi.fn(),
  loggerError: vi.fn(),
  updateSpy: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  headers: async () => new Headers(requete.cookie ? { cookie: requete.cookie } : {}),
}));
vi.mock('@/lib/logger', () => ({
  logger: { error: loggerError, warn: vi.fn(), info: vi.fn() },
}));
// Le vrai service, avec un espion sur update pour voir les arguments recus.
vi.mock('@/services/beta-feedback.service', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/services/beta-feedback.service')>();
  return {
    ...real,
    createBetaFeedbackService: (client: Parameters<typeof real.createBetaFeedbackService>[0]) => {
      const service = real.createBetaFeedbackService(client);
      return {
        ...service,
        update: (...args: Parameters<typeof service.update>) => {
          updateSpy(...args);
          return service.update(...args);
        },
      };
    },
  };
});
vi.mock('@/lib/rate-limit', () => ({
  betaFeedbackLimiter: { check: (...a: unknown[]) => check(...a) },
  getClientIpFromHeaders: () => '127.0.0.1',
}));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ from: () => ({ insert: (...a: unknown[]) => insert(...a) }) }),
}));
vi.mock('@/lib/auth/require-super-admin', () => ({ requireSuperAdmin }));

import { actionSubmitBetaFeedback, actionUpdateBetaFeedback } from '../beta-feedback';

const valeurs = {
  typeRetour: 'experience',
  noteGlobale: 5,
  fonctionsTestees: ['menu_qr'] as Fonction[],
  appareil: 'iphone',
  ceQuiPlait: 'Le menu client est clair.',
  gravite: 'mineur',
  ecran: 'Menu client',
  continuer: 'oui',
  avisPrix: 'trop_cher',
  prenom: 'Awa',
  typeCommerce: 'restaurant',
  recontact: true,
  whatsapp: '+226 70 00 00 00',
} as const;

const idee = {
  typeRetour: 'fonctionnalite',
  titre: 'Photo de chaque plat',
  description: 'Ajouter une photo pour chaque plat du menu.',
  importance: 'indispensable',
  prenom: 'Awa',
  typeCommerce: 'restaurant',
  recontact: false,
} as const;

describe('actionSubmitBetaFeedback', () => {
  beforeEach(() => {
    check.mockReset().mockResolvedValue({ success: true });
    insert.mockReset().mockResolvedValue({ error: null });
    requireSuperAdmin.mockReset();
    vi.unstubAllEnvs();
    requete.cookie = '';
  });

  it('refuse quand le limiteur bloque, sans rien inserer', async () => {
    check.mockResolvedValue({ success: false });
    expect(await actionSubmitBetaFeedback({ ...valeurs }, '')).toEqual({
      success: false,
      error: 'rateLimited',
    });
    expect(insert).not.toHaveBeenCalled();
  });

  it('limiteur refuse avec limit > 0 : rateLimited', async () => {
    check.mockResolvedValue({ success: false, limit: 5 });
    expect(await actionSubmitBetaFeedback({ ...valeurs }, '')).toEqual({
      success: false,
      error: 'rateLimited',
    });
  });

  it('limiteur en panne (limit 0) : failed, pas rateLimited, rien insere', async () => {
    check.mockResolvedValue({ success: false, limit: 0 });
    expect(await actionSubmitBetaFeedback({ ...valeurs }, '')).toEqual({
      success: false,
      error: 'failed',
    });
    expect(insert).not.toHaveBeenCalled();
  });

  it('repond succes au robot du pot de miel sans inserer', async () => {
    expect(await actionSubmitBetaFeedback({ ...valeurs }, 'spam.example')).toEqual({
      success: true,
    });
    expect(insert).not.toHaveBeenCalled();
  });

  describe("code d'acces testeurs (BETA_ACCESS_CODE)", () => {
    it('variable absente : le formulaire reste ouvert', async () => {
      expect(await actionSubmitBetaFeedback({ ...valeurs }, '')).toEqual({ success: true });
    });

    it('variable definie, bon code : le retour est enregistre', async () => {
      vi.stubEnv('BETA_ACCESS_CODE', 'secret-groupe-12345');
      expect(await actionSubmitBetaFeedback({ ...valeurs }, '', 'secret-groupe-12345')).toEqual({
        success: true,
      });
      expect(insert).toHaveBeenCalledTimes(1);
    });

    it('variable definie, code absent ou faux, non connecte : refuse sans inserer', async () => {
      vi.stubEnv('BETA_ACCESS_CODE', 'secret-groupe-12345');
      for (const code of ['', 'mauvais']) {
        expect(await actionSubmitBetaFeedback({ ...valeurs }, '', code)).toEqual({
          success: false,
          error: 'access',
        });
      }
      expect(insert).not.toHaveBeenCalled();
    });

    it('variable definie, compte connecte mais sans code : refuse (inscription publique)', async () => {
      vi.stubEnv('BETA_ACCESS_CODE', 'secret-groupe-12345');
      requete.cookie = 'sb-projet-auth-token=session-simulee';
      expect(await actionSubmitBetaFeedback({ ...valeurs }, '')).toEqual({
        success: false,
        error: 'access',
      });
      expect(insert).not.toHaveBeenCalled();
    });

    it('code non texte envoye par un client : refuse sans lever', async () => {
      vi.stubEnv('BETA_ACCESS_CODE', 'secret-groupe-12345');
      const mauvais = { a: 1 } as unknown as string;
      expect(await actionSubmitBetaFeedback({ ...valeurs }, '', mauvais)).toEqual({
        success: false,
        error: 'access',
      });
    });

    it('code configure trop court : formulaire ferme pour tous, meme avec le bon code', async () => {
      vi.stubEnv('BETA_ACCESS_CODE', 'court');
      expect(await actionSubmitBetaFeedback({ ...valeurs }, '', 'court')).toEqual({
        success: false,
        error: 'failed',
      });
      expect(insert).not.toHaveBeenCalled();
    });
  });

  it('refuse des donnees invalides', async () => {
    const r = await actionSubmitBetaFeedback({ ...valeurs, noteGlobale: 6 }, '');
    expect(r).toEqual({ success: false, error: 'invalid' });
    expect(insert).not.toHaveBeenCalled();
  });

  it('insere une experience avec les colonnes snake_case', async () => {
    expect(await actionSubmitBetaFeedback({ ...valeurs }, '')).toEqual({ success: true });
    expect(insert).toHaveBeenCalledWith({
      prenom: 'Awa',
      type_commerce: 'restaurant',
      type_retour: 'experience',
      note_globale: 5,
      fonctions_testees: ['menu_qr'],
      appareil: 'iphone',
      ce_qui_plait: 'Le menu client est clair.',
      ce_qui_coince: null,
      gravite: 'mineur',
      ecran: 'Menu client',
      continuer: 'oui',
      frein: null,
      avis_prix: 'trop_cher',
      recontact: true,
      whatsapp: '+226 70 00 00 00',
    });
  });

  it('insere une idee sans les colonnes d experience', async () => {
    expect(await actionSubmitBetaFeedback({ ...idee }, '')).toEqual({ success: true });
    expect(insert).toHaveBeenCalledWith({
      prenom: 'Awa',
      type_commerce: 'restaurant',
      type_retour: 'fonctionnalite',
      titre: 'Photo de chaque plat',
      description: 'Ajouter une photo pour chaque plat du menu.',
      importance: 'indispensable',
      recontact: false,
      whatsapp: null,
    });
  });

  it('renvoie failed quand l insertion echoue, sans journaliser l erreur complete', async () => {
    loggerError.mockReset();
    insert.mockResolvedValue({
      error: {
        code: '23514',
        message: 'new row violates check constraint',
        details: 'Failing row contains (Awa, +226 70 00 00 00, Ajouter une photo)',
      },
    });
    expect(await actionSubmitBetaFeedback({ ...valeurs }, '')).toEqual({
      success: false,
      error: 'failed',
    });
    expect(loggerError).toHaveBeenCalledTimes(1);
    const [, erreur, contexte] = loggerError.mock.calls[0];
    // Temoin : le 2e argument (l'objet d'erreur complet) n'est jamais transmis.
    expect(erreur).toBeUndefined();
    expect(contexte).toEqual({ code: '23514' });
    // Aucune donnee du testeur dans ce qui part au journal.
    const journal = JSON.stringify(loggerError.mock.calls);
    expect(journal).not.toContain('Awa');
    expect(journal).not.toContain('+226');
  });
});

describe('actionUpdateBetaFeedback', () => {
  const ID = '3f1b6a52-8f4e-4c1a-9d2e-0a1b2c3d4e5f';

  beforeEach(() => {
    requireSuperAdmin.mockReset();
    updateSpy.mockReset();
  });

  it('met a jour avec le client de session et appelle le service avec un seul argument', async () => {
    const eq = vi.fn().mockResolvedValue({ error: null, count: 1 });
    const update = vi.fn(() => ({ eq }));
    requireSuperAdmin.mockResolvedValue({ supabase: { from: () => ({ update }) } });
    const r = await actionUpdateBetaFeedback({ id: ID, statut: 'traite', noteInterne: ' ok ' });
    expect(r).toEqual({ success: true });
    // Fenetre de 15 min, la meme que la politique UPDATE de la base (PR #645):
    // a 12 h, la base refusait en silence et la boite de code ne s'ouvrait pas.
    expect(requireSuperAdmin).toHaveBeenCalledWith({ recentWithinSeconds: 15 * 60 });
    expect(updateSpy).toHaveBeenCalledTimes(1);
    // Temoin : plus de second argument (acteur), la base pose traite_par elle-meme.
    expect(updateSpy.mock.calls[0]).toHaveLength(1);
    expect(updateSpy.mock.calls[0][0]).toEqual({ id: ID, statut: 'traite', noteInterne: 'ok' });
    expect(update).toHaveBeenCalledWith(
      { statut: 'traite', note_interne: 'ok' },
      { count: 'exact' },
    );
  });

  it('renvoie une erreur quand aucune ligne n est touchee', async () => {
    const eq = vi.fn().mockResolvedValue({ error: null, count: 0 });
    requireSuperAdmin.mockResolvedValue({
      supabase: { from: () => ({ update: () => ({ eq }) }) },
    });
    const r = await actionUpdateBetaFeedback({ id: ID, statut: 'traite' });
    expect(r.error).toBe('Retour introuvable');
    expect(r.success).toBeUndefined();
  });

  it('refuse un statut invalide sans toucher la base', async () => {
    requireSuperAdmin.mockResolvedValue({ supabase: {} });
    const r = await actionUpdateBetaFeedback({ id: ID, statut: 'archive' });
    expect(r.error).toBe('Statut invalide.');
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('refuse un non super administrateur', async () => {
    requireSuperAdmin.mockRejectedValue(new AuthError('Acces refuse', 403));
    const r = await actionUpdateBetaFeedback({
      id: '3f1b6a52-8f4e-4c1a-9d2e-0a1b2c3d4e5f',
      statut: 'traite',
    });
    expect(r.error).toBe('Acces refuse');
    expect(r.success).toBeUndefined();
  });

  it('une preuve trop ancienne remonte avec son code (la boite s ouvre)', async () => {
    requireSuperAdmin.mockRejectedValue(
      new AuthError('Reverification requise', 403, 'reverification_requise'),
    );
    const r = await actionUpdateBetaFeedback({ id: ID, statut: 'traite' });
    expect(r).toEqual({ error: 'Reverification requise', code: 'reverification_requise' });
  });
});
