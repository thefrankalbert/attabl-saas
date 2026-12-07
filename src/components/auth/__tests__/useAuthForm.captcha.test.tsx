// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';

/**
 * Deux jetons Turnstile a la connexion (test d'intrusion, M1): `cfToken` est
 * valide par l'application, `captchaToken` part vers le serveur Auth. Un jeton
 * ne sert qu'une fois: les deux widgets sont remis a zero apres CHAQUE reponse,
 * sinon le deuxieme essai apres un mauvais mot de passe part avec des jetons
 * deja brules.
 */
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: {} }) }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/offline/browser-logout-cleanup', () => ({
  prepareLogoutInBrowser: vi.fn(async () => undefined),
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { useAuthForm } from '../useAuthForm';

const fetchMock = vi.fn();

function wrapper({ children }: { children: React.ReactNode }) {
  return (
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      {children}
    </NextIntlClientProvider>
  );
}

describe('useAuthForm: jetons Turnstile de la connexion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: 'Email ou mot de passe incorrect.' }), { status: 401 }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('envoie les deux jetons, puis remet les deux widgets a zero apres la reponse', async () => {
    const { result } = renderHook(() => useAuthForm('login'), { wrapper });
    const resetA = vi.fn();
    const resetB = vi.fn();
    result.current.widgetRef.current = { reset: resetA } as never;
    result.current.widgetAuthRef.current = { reset: resetB } as never;
    act(() => {
      result.current.setEmail('awa@resto.test');
      result.current.setPassword('mauvais');
      result.current.setCfToken('jeton-a');
      result.current.setCaptchaToken('jeton-b');
    });

    await act(async () => {
      await result.current.handleSubmit({ preventDefault: () => undefined } as React.FormEvent);
    });

    const corps = JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body) as Record<
      string,
      string
    >;
    expect(corps.cfToken).toBe('jeton-a');
    expect(corps.captchaToken).toBe('jeton-b');
    // Echec 401: les deux jetons sont consommes, les deux widgets repartent.
    expect(resetA).toHaveBeenCalledTimes(1);
    expect(resetB).toHaveBeenCalledTimes(1);
    expect(result.current.cfToken).toBe('');
    expect(result.current.captchaToken).toBe('');
  });
});
