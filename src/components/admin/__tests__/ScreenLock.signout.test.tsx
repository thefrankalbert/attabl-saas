// @vitest-environment happy-dom
/**
 * Sortie de l'ecran de verrouillage (controle du 23/12/2026) : un compte sans
 * mot de passe (connexion Google) ou un oubli ne doit pas bloquer la caisse.
 */
import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({
  useTimeZone: () => 'Africa/Abidjan',
  useTranslations: () => (cle: string) => cle,
  useLocale: () => 'fr-FR',
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/admin' }));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }),
}));
vi.mock('@/components/auth/SecurityCheck', () => ({ SecurityCheck: () => null }));
const preparer = vi.fn();
vi.mock('@/lib/offline/browser-logout-cleanup', () => ({
  prepareLogoutInBrowser: (...a: unknown[]) => preparer(...a),
}));

import { ScreenLock } from '../ScreenLock';

const assign = vi.fn();
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  MotionGlobalConfig.skipAnimations = true;
  preparer.mockResolvedValue({ blocked: false, pending: 0, lost: 0 });
  fetchMock = vi.fn().mockResolvedValue({ type: 'opaqueredirect', ok: false });
  vi.stubGlobal('fetch', fetchMock);
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...window.location, assign },
  });
});

afterEach(() => {
  MotionGlobalConfig.skipAnimations = false;
  vi.unstubAllGlobals();
  assign.mockClear();
});

async function cliquerSortie() {
  render(<ScreenLock mode="password" isLocked onUnlock={vi.fn()} tenantName="Test" />);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'signOut' }));
  });
}

describe('ScreenLock : se deconnecter', () => {
  it('deconnecte puis ouvre la page de connexion, sans mot de passe', async () => {
    const apresSortie = vi.fn();
    render(
      <ScreenLock
        mode="password"
        isLocked
        onUnlock={vi.fn()}
        onSignedOut={apresSortie}
        tenantName="Test"
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'signOut' }));
    });
    expect(apresSortie).toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/signout', {
      method: 'POST',
      redirect: 'manual',
    });
    expect(assign).toHaveBeenCalledWith('/login');
  });

  it('liste a verifier seule : le premier appui le dit, le second deconnecte', async () => {
    preparer.mockResolvedValue({ blocked: true, pending: 0, lost: 1 });
    await cliquerSortie();
    expect(screen.getByText('signOutListLeft')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'signOut' }));
    });
    expect(preparer).toHaveBeenLastCalledWith({ force: true });
    expect(assign).toHaveBeenCalledWith('/login');
  });

  it('une operation de plus entre les deux appuis : annoncee avant de sortir', async () => {
    preparer.mockResolvedValue({ blocked: true, pending: 0, lost: 1 });
    await cliquerSortie();
    preparer.mockResolvedValue({ blocked: true, pending: 0, lost: 2 });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'signOut' }));
    });
    expect(preparer).not.toHaveBeenCalledWith({ force: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('commandes hors ligne en attente : pas de deconnexion, message', async () => {
    preparer.mockResolvedValue({ blocked: true, pending: 2, lost: 0 });
    await cliquerSortie();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    expect(screen.getByText('signOutBlocked')).toBeInTheDocument();
  });

  it('temoin : echec du serveur, on reste sur le verrou avec un message', async () => {
    fetchMock.mockResolvedValue({ type: 'basic', ok: false, status: 502 });
    await cliquerSortie();
    expect(assign).not.toHaveBeenCalled();
    expect(screen.getByText('signOutFailed')).toBeInTheDocument();
  });

  it('mode simple toucher : pas de bouton de sortie', () => {
    render(<ScreenLock mode="overlay" isLocked onUnlock={vi.fn()} tenantName="Test" />);
    expect(screen.queryByRole('button', { name: 'signOut' })).toBeNull();
  });
});
