// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

/**
 * Revue securite #636 (E4): en mode activation, le formulaire du mot de passe
 * n'apparait QUE si le compte (adresse masquee) a pu etre affiche. Un echec
 * de lecture ferme la page et propose de reessayer.
 */

const getUser = vi.fn();
const fetchMock = vi.fn();

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams('activation=1'),
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
      getUser: (...a: unknown[]) => getUser(...a),
    },
  }),
}));
vi.mock('@/components/auth/AuthShell', () => ({
  AuthShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/auth/AuthCard', () => ({
  AuthCard: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/auth/AuthFormSkeleton', () => ({ AuthFormSkeleton: () => <div /> }));

import ResetPasswordPage from '../page';

const COMPTE = { maskedEmail: 'a***@jardin.test', restaurantName: 'Le Jardin' };

function reponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

describe('page du mot de passe, mode activation (E4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', fetchMock);
    getUser.mockResolvedValue({ data: { user: { id: 'u-1' } } });
  });

  it('temoin: compte lu, adresse masquee affichee avec le formulaire', async () => {
    fetchMock.mockResolvedValue(reponse(200, COMPTE));
    render(<ResetPasswordPage />);
    expect(
      await screen.findByPlaceholderText('newPasswordPlaceholder', undefined, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/activation', expect.anything());
    expect(screen.getByText(/activationAccount/)).toBeInTheDocument();
  });

  it('lecture en echec: pas de formulaire, message clair et bouton Reessayer', async () => {
    fetchMock.mockResolvedValue(reponse(500, { code: 'GENERIC' }));
    render(<ResetPasswordPage />);
    expect(
      await screen.findByText('activationAccountErrorTitle', undefined, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('newPasswordPlaceholder')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'activationAccountRetry' })).toBeInTheDocument();
  });

  it('erreur reseau: page fermee aussi', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<ResetPasswordPage />);
    expect(
      await screen.findByText('activationAccountErrorTitle', undefined, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('newPasswordPlaceholder')).not.toBeInTheDocument();
  });

  it('Reessayer relit le compte et affiche alors le formulaire', async () => {
    fetchMock.mockResolvedValueOnce(reponse(500, { code: 'GENERIC' }));
    fetchMock.mockResolvedValueOnce(reponse(200, COMPTE));
    render(<ResetPasswordPage />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'activationAccountRetry' }, { timeout: 3000 }),
    );
    expect(await screen.findByPlaceholderText('newPasswordPlaceholder')).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('activationAccountErrorTitle')).not.toBeInTheDocument();
  });
});
