// @vitest-environment happy-dom
import React, { StrictMode } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import CheckoutPage from '../page';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('plan=pro&interval=yearly&tenant=demo'),
  useRouter: () => ({ replace: vi.fn() }),
}));
vi.mock('@/components/checkout/CheckoutView', () => ({
  CheckoutView: ({ clientSecret }: { clientSecret: string }) => (
    <div data-testid="view">{clientSecret}</div>
  ),
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn() } }));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <StrictMode>
    <NextIntlClientProvider locale="fr-FR" messages={messages}>
      {children}
    </NextIntlClientProvider>
  </StrictMode>
);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('page /checkout', () => {
  it('ne demande qu une session, meme quand React rejoue l effet (sinon le serveur ferme celle affichee)', async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ clientSecret: 'cs_test_secret_unique' }, { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<CheckoutPage />, { wrapper });
    await waitFor(() =>
      expect(screen.getByTestId('view')).toHaveTextContent('cs_test_secret_unique'),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("montre l'ecran d'erreur quand le serveur refuse", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'refus' }, { status: 409 })),
    );
    render(<CheckoutPage />, { wrapper });
    await waitFor(() =>
      expect(screen.getByText("Le paiement ne s'est pas chargé")).toBeInTheDocument(),
    );
  });
  // Ce que voit le proprietaire pour chaque code de l'API. Sans ces messages,
  // tout refus (dont la limite d'essais) disait seulement "ne s'est pas charge".
  const p = messages.checkout.page;
  const e = p.errors;
  it.each([
    ['RATE_LIMITED', e.rateLimitedTitle, e.rateLimitedDescription, true],
    ['EXISTING_SUBSCRIPTION', e.existingTitle, e.existingDescription, false],
    ['MANUAL_SUBSCRIPTION_ACTIVE', e.manualActiveTitle, e.manualActiveDescription, false],
    ['NOT_OWNER', e.notOwnerTitle, e.notOwnerDescription, false],
    ['MFA_REQUIRED', e.mfaTitle, messages.errors.mfaRequired, false],
    ['TENANT_SUSPENDED', e.suspendedTitle, e.suspendedDescription, false],
    ['NO_ACCESS', e.noAccessTitle, e.noAccessDescription, false],
    ['TENANT_AMBIGU', e.ambiguousTitle, e.ambiguousDescription, false],
    ['NOT_FOUND', e.notFoundTitle, e.notFoundDescription, false],
    ['SUBSCRIPTION_CHECK_FAILED', e.checkFailedTitle, e.checkFailedDescription, true],
  ])('code %s: son propre message', async (code, titre, description, reessai) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'x', code }, { status: 400 })),
    );
    render(<CheckoutPage />, { wrapper });
    await waitFor(() => expect(screen.getByText(titre)).toBeInTheDocument());
    expect(screen.getByText(description)).toBeInTheDocument();
    expect(screen.queryByText(p.errorTitle)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: p.back })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: e.retry }) !== null).toBe(reessai);
  });

  it('code inconnu: texte generique, et Reessayer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'x', code: 'INCONNU' }, { status: 500 })),
    );
    render(<CheckoutPage />, { wrapper });
    await waitFor(() => expect(screen.getByText(p.errorTitle)).toBeInTheDocument());
    expect(screen.getByText(p.errorDescription)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: e.retry })).toBeInTheDocument();
  });

  it('limite d essais: annonce l attente lue dans Retry-After', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          { error: 'x', code: 'RATE_LIMITED' },
          { status: 429, headers: { 'Retry-After': '290' } },
        ),
      ),
    );
    render(<CheckoutPage />, { wrapper });
    await waitFor(() =>
      expect(screen.getByText('Vous pourrez réessayer dans 5 minutes.')).toBeInTheDocument(),
    );
  });

  it('abonnement deja actif: renvoie vers la page Abonnement du restaurant', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ error: 'x', code: 'EXISTING_SUBSCRIPTION' }, { status: 409 }),
      ),
    );
    render(<CheckoutPage />, { wrapper });
    const lien = await screen.findByRole('link', { name: e.existingCta });
    expect(lien).toHaveAttribute('href', '/sites/demo/admin/subscription');
  });

  it('double authentification: renvoie vers le code, puis revient ici', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'x', code: 'MFA_REQUIRED' }, { status: 403 })),
    );
    render(<CheckoutPage />, { wrapper });
    const lien = await screen.findByRole('link', { name: e.mfaCta });
    expect(lien).toHaveAttribute(
      'href',
      `/auth/mfa?next=${encodeURIComponent('/checkout?plan=pro&interval=yearly&tenant=demo')}`,
    );
  });

  it('Reessayer redemande une session, et la page s affiche si elle arrive', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ error: 'x', code: 'RATE_LIMITED' }, { status: 429 }))
      .mockResolvedValueOnce(Response.json({ clientSecret: 'cs_apres_attente' }, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<CheckoutPage />, { wrapper });
    fireEvent.click(await screen.findByRole('button', { name: e.retry }));
    await waitFor(() => expect(screen.getByTestId('view')).toHaveTextContent('cs_apres_attente'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
