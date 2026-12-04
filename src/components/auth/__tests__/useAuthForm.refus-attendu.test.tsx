// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';

/**
 * Sentry ATTABL-SAAS-40: un mot de passe faux (refus 4xx de /api/login) est un
 * cas normal, pas une erreur. Seul un vrai incident (5xx) part en erreur.
 */
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: {} }) }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/offline/browser-logout-cleanup', () => ({
  prepareLogoutInBrowser: vi.fn(async () => undefined),
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { logger } from '@/lib/logger';
import { useAuthForm } from '../useAuthForm';

const fetchMock = vi.fn();

function wrapper({ children }: { children: React.ReactNode }) {
  return (
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      {children}
    </NextIntlClientProvider>
  );
}

async function submitLogin(status: number, error: string) {
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ error }), { status }));
  const { result } = renderHook(() => useAuthForm('login'), { wrapper });
  act(() => {
    result.current.setEmail('awa@resto.test');
    result.current.setPassword('mauvais-mot-de-passe');
  });
  await act(async () => {
    await result.current.handleSubmit({ preventDefault: () => undefined } as React.FormEvent);
  });
  return result.current.error;
}

describe('useAuthForm: refus attendus et erreurs reelles', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('mot de passe faux (401): message affiche, journal info, aucune erreur Sentry', async () => {
    const error = await submitLogin(401, 'Email ou mot de passe incorrect.');
    expect(error).toBe('Email ou mot de passe incorrect.');
    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith('Auth form submit refused', {
      mode: 'login',
      status: 401,
    });
    // Aucune donnee personnelle dans le journal.
    expect(JSON.stringify(vi.mocked(logger.info).mock.calls)).not.toContain('awa@resto.test');
  });

  it('trop de tentatives (429): refus attendu aussi', async () => {
    await submitLogin(429, 'Trop de tentatives.');
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('panne serveur (500): reste une erreur Sentry (temoin positif)', async () => {
    await submitLogin(500, 'Erreur interne.');
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.info).not.toHaveBeenCalled();
  });
});
