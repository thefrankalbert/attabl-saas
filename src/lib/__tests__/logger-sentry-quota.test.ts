/**
 * Quota Sentry (19/12/2026): la panne de la base du 17/12 a produit environ
 * 2 400 evenements identiques (un "Battement de tache non enregistre" et un
 * "Reminders: tick failed" par minute) et vide le quota mensuel d'erreurs.
 * Ensuite, de vraies erreurs se sont perdues (523 refusees le 18/12).
 * Un meme message ne part plus vers Sentry qu'une fois par fenetre de
 * 10 minutes; le nombre retenu accompagne l'envoi suivant. Les journaux
 * (stdout) gardent tout.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Sentry from '@sentry/nextjs';

vi.mock('@sentry/nextjs', () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
  addBreadcrumb: vi.fn(),
}));

const MINUTE = 60_000;

describe('logger: un meme message au plus une fois par 10 min vers Sentry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T10:09:00Z'));
    vi.stubEnv('NODE_ENV', 'production');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.mocked(Sentry.captureMessage).mockClear();
    vi.mocked(Sentry.captureException).mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.resetModules();
    vi.restoreAllMocks();
  });

  it('panne de 60 min, un avertissement par minute: 6 envois au lieu de 60', async () => {
    const { logger } = await import('@/lib/logger');
    for (let m = 0; m < 60; m++) {
      logger.warn('Battement de tache non enregistre', { job: 'reminders' });
      vi.advanceTimersByTime(MINUTE);
    }
    expect(Sentry.captureMessage).toHaveBeenCalledTimes(6);
    // Les journaux, eux, gardent tout.
    expect(console.warn).toHaveBeenCalledTimes(60);
  });

  it('le nombre retenu accompagne l envoi suivant', async () => {
    const { logger } = await import('@/lib/logger');
    for (let m = 0; m < 11; m++) {
      logger.warn('Battement de tache non enregistre', { job: 'reminders' });
      vi.advanceTimersByTime(MINUTE);
    }
    const appels = vi.mocked(Sentry.captureMessage).mock.calls;
    expect(appels).toHaveLength(2);
    expect(appels[1][1]).toMatchObject({ extra: { envoisRetenus: 9 } });
  });

  it('erreurs: meme regle, par message et par erreur', async () => {
    const { logger } = await import('@/lib/logger');
    for (let i = 0; i < 5; i++) logger.error('Reminders: tick failed', new Error('fetch failed'));
    logger.error('Reminders: tick failed', new Error('autre cause'));
    expect(Sentry.captureException).toHaveBeenCalledTimes(2);
  });

  it('temoin: des messages differents partent tous', async () => {
    const { logger } = await import('@/lib/logger');
    logger.warn('A');
    logger.warn('B');
    logger.error('C', new Error('x'));
    expect(Sentry.captureMessage).toHaveBeenCalledTimes(2);
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it('temoin: le meme message repart apres 10 min', async () => {
    const { logger } = await import('@/lib/logger');
    logger.warn('A');
    vi.advanceTimersByTime(10 * MINUTE);
    logger.warn('A');
    expect(Sentry.captureMessage).toHaveBeenCalledTimes(2);
  });
});
