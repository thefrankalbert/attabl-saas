// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';

/**
 * Lot 4 : page d'acceptation d'un lien WhatsApp (conception A.2, A.3, H3).
 */
const h = vi.hoisted(() => ({ search: '', signInWithOAuth: vi.fn() }));
// Objet STABLE par valeur, comme dans Next : un nouvel objet a chaque rendu
// relancerait l'effet de la page en boucle.
const paramsCache = vi.hoisted(() => new Map<string, URLSearchParams>());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => {
    if (!paramsCache.has(h.search)) paramsCache.set(h.search, new URLSearchParams(h.search));
    return paramsCache.get(h.search) as URLSearchParams;
  },
}));
vi.mock('@/components/auth/AuthFrame', () => ({
  AuthFrame: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({ auth: { signInWithOAuth: h.signInWithOAuth } }),
}));

import AcceptInvitePage from '../page';

const TOKEN = 'a'.repeat(64);
const fetchMock = vi.fn();
const calls = (path: string) => fetchMock.mock.calls.filter(([url]) => String(url) === path);

function validateAnswer(sessionEmail: string | null) {
  return {
    valid: true,
    canal: 'lien',
    firstName: 'Awa',
    postes: ['waiter'],
    restaurant: { name: 'Le Jardin', logoUrl: null },
    sessionEmail,
    viaCookie: false,
  };
}

function route(sessionEmail: string | null) {
  fetchMock.mockImplementation(async (url: string) => {
    if (url === '/api/invitations/validate') {
      return new Response(JSON.stringify(validateAnswer(sessionEmail)), { status: 200 });
    }
    if (url === '/api/invitations/accept-link') {
      return new Response(JSON.stringify({ success: true, tenantSlug: 'jardin' }), { status: 200 });
    }
    return new Response('{"success":true}', { status: 200 });
  });
}

function renderPage() {
  return render(
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      <AcceptInvitePage />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  h.search = '';
  h.signInWithOAuth.mockReset().mockResolvedValue({ error: null });
  window.history.replaceState(null, '', `/auth/accept-invite#t=${TOKEN}`);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('page d invitation : lien WhatsApp', () => {
  it('lit le jeton du fragment, l efface de la barre d adresse, le valide en corps JSON', async () => {
    route(null);
    renderPage();
    await screen.findByText('Bonjour Awa');
    expect(window.location.hash).toBe('');
    const [, init] = calls('/api/invitations/validate')[0];
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ token: TOKEN });
    expect(
      screen.getByText(/Le Jardin vous attend dans son équipe, comme Serveur/),
    ).toBeInTheDocument();
  });

  it('ne lit plus ?token= : un ancien lien est annonce EXPIRE et retire de l adresse', async () => {
    window.history.replaceState(null, '', `/auth/accept-invite?token=${TOKEN}`);
    h.search = `token=${TOKEN}`;
    route(null);
    renderPage();
    await screen.findByText(/Ce lien d'invitation a expiré/);
    expect(calls('/api/invitations/validate')).toHaveLength(0);
    expect(screen.queryByText('Bonjour Awa')).not.toBeInTheDocument();
    expect(window.location.search).toBe('');
  });

  it('temoin : sans jeton ni ancien parametre, le lien est INVALIDE (pas expire)', async () => {
    window.history.replaceState(null, '', '/auth/accept-invite');
    route(null);
    renderPage();
    await screen.findByText(/Lien d'invitation invalide/);
    expect(screen.queryByText(/Ce lien d'invitation a expiré/)).not.toBeInTheDocument();
  });

  it('sans session : Google ou e-mail ; Google pose d abord le cookie signe', async () => {
    route(null);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Continuer avec Google' }));
    await waitFor(() => expect(h.signInWithOAuth).toHaveBeenCalled());
    const [, init] = calls('/api/invitations/intent')[0];
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ token: TOKEN });
    expect(calls('/api/invitations/accept-link')).toHaveLength(0);
  });

  it('acces par e-mail : meme phrase quelle que soit l issue', async () => {
    route(null);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Recevoir mon accès par e-mail' }));
    fireEvent.change(screen.getByLabelText('Votre adresse e-mail'), {
      target: { value: 'awa@gmail.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Recevoir mon accès' }));
    expect(
      await screen.findByText(
        "Si cette adresse peut rejoindre l'équipe, un e-mail vient de partir. Il est valable 24 heures.",
      ),
    ).toBeInTheDocument();
    const [, init] = calls('/api/invitations/link/email')[0];
    expect(JSON.parse(String((init as RequestInit).body))).toMatchObject({
      token: TOKEN,
      email: 'awa@gmail.com',
    });
  });

  it('deja connecte : "Ce n est pas vous ?" affiche, AUCUNE acceptation sans clic', async () => {
    route('awa@gmail.com');
    renderPage();
    await screen.findByText(/Connecté en tant que awa@gmail.com/);
    expect(
      screen.getByRole('button', { name: "Ce n'est pas vous ? Se déconnecter" }),
    ).toBeInTheDocument();
    // Laisser passer les effets: toujours aucun appel d'acceptation.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls('/api/invitations/accept-link')).toHaveLength(0);
  });

  it('temoin : un clic sur "Rejoindre" fait UNE acceptation, avec le jeton', async () => {
    route('awa@gmail.com');
    renderPage();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Rejoindre Le Jardin comme Serveur' }),
    );
    await waitFor(() => expect(calls('/api/invitations/accept-link')).toHaveLength(1));
    const [, init] = calls('/api/invitations/accept-link')[0];
    expect((init as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((init as RequestInit).body))).toMatchObject({ token: TOKEN });
  });

  it('F3 : la redirection differee apres adhesion est annulee au demontage', async () => {
    const setSpy = vi.spyOn(globalThis, 'setTimeout');
    const clearSpy = vi.spyOn(globalThis, 'clearTimeout');
    route('awa@gmail.com');
    const { unmount } = renderPage();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Rejoindre Le Jardin comme Serveur' }),
    );
    await waitFor(() => expect(setSpy.mock.calls.some(([, ms]) => ms === 1500)).toBe(true));
    const index = setSpy.mock.calls.findIndex(([, ms]) => ms === 1500);
    const timerId = setSpy.mock.results[index].value;
    unmount();
    expect(clearSpy).toHaveBeenCalledWith(timerId);
    setSpy.mockRestore();
    clearSpy.mockRestore();
  });

  it('retour de Google (?suite=google) : validation par le cookie, sans jeton', async () => {
    window.history.replaceState(null, '', '/auth/accept-invite?suite=google');
    h.search = 'suite=google';
    route('awa@gmail.com');
    renderPage();
    await screen.findByRole('button', { name: 'Annuler' });
    const [, init] = calls('/api/invitations/validate')[0];
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({});
    expect(calls('/api/invitations/accept-link')).toHaveLength(0);
  });
});

describe('retour de Google quand l invitation n existe plus (audit PR #550 M1)', () => {
  function validateStatus(status: number) {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/invitations/validate') {
        return new Response(JSON.stringify({ valid: false }), { status });
      }
      return new Response('{"success":true}', { status: 200 });
    });
  }

  it.each([404, 410])(
    'validation %i apres Google : cookie efface et compte neuf supprime (DELETE), message clair',
    async (status) => {
      window.history.replaceState(null, '', '/auth/accept-invite?suite=google');
      h.search = 'suite=google';
      validateStatus(status);
      renderPage();
      await screen.findByText(/Ce lien n'est plus valable/);
      const deletes = calls('/api/invitations/accept-link');
      expect(deletes).toHaveLength(1);
      expect((deletes[0][1] as RequestInit).method).toBe('DELETE');
    },
  );

  it('temoin negatif : un lien invalide SANS retour de Google n appelle aucun DELETE', async () => {
    validateStatus(404);
    renderPage();
    await screen.findByText(/Lien d'invitation invalide/);
    expect(calls('/api/invitations/accept-link')).toHaveLength(0);
  });

  it('temoin negatif : retour de Google sans cookie (400) ne ferme pas la session', async () => {
    window.history.replaceState(null, '', '/auth/accept-invite?suite=google');
    h.search = 'suite=google';
    validateStatus(400);
    renderPage();
    await screen.findByText(/Lien d'invitation invalide/);
    expect(calls('/api/invitations/accept-link')).toHaveLength(0);
  });
});

describe('Google : retour sur l origine de la page (audit PR #550 F4)', () => {
  it('redirectTo suit window.location.origin, pas NEXT_PUBLIC_APP_URL', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://autre-hote.example');
    route(null);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Continuer avec Google' }));
    await waitFor(() => expect(h.signInWithOAuth).toHaveBeenCalled());
    const options = h.signInWithOAuth.mock.calls[0][0].options;
    expect(options.redirectTo).toBe(`${window.location.origin}/auth/callback`);
    expect(options.redirectTo).not.toContain('autre-hote');
    vi.unstubAllEnvs();
  });
});

describe('retour de la double authentification (N4)', () => {
  it('l adresse de retour est encodee : suite=google reste un parametre de la page', async () => {
    const { MFA_RETURN_URL } = await import('@/components/auth/invite/useLinkInvite');
    const next = new URL(MFA_RETURN_URL, 'https://attabl.com').searchParams;
    expect(next.get('next')).toBe('/auth/accept-invite?suite=google');
    expect(next.get('suite')).toBeNull();
  });
});
