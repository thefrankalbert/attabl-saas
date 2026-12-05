// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';

/** Audit E1b: ouvertes depuis l'app (?source=app), les pages marketing n'appellent ni aux tarifs ni a l'inscription. */
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl');
  return {
    getTranslations: async (ns: string) =>
      createTranslator({ locale: 'fr-FR', messages: fr, namespace: ns } as never),
  };
});
vi.mock('next/navigation', () => ({
  usePathname: () => '/support',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));

import { HideInApp } from '../HideInApp';
import { InAppMode } from '../InAppMode';
import Header from '../Header';
import Footer from '../Footer';

const visit = (query: string) => window.history.replaceState({}, '', `/support${query}`);
const hrefs = () => Array.from(document.querySelectorAll('a')).map((a) => a.getAttribute('href'));
const shown = (prefix: string) =>
  Array.from(document.querySelectorAll('a')).filter(
    (a) => a.getAttribute('href')?.startsWith(prefix) && getComputedStyle(a).display !== 'none',
  ).length;

const withIntl = (ui: React.ReactNode) => (
  <NextIntlClientProvider locale="fr-FR" messages={fr}>
    {ui}
  </NextIntlClientProvider>
);
const header = () =>
  withIntl(
    <>
      <InAppMode />
      <Header />
    </>,
  );

describe('mode app', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    document.documentElement.removeAttribute('data-in-app');
    visit('');
  });

  it('temoin: visiteur normal, rien de masque et connexion sans source', () => {
    render(header());
    expect(document.documentElement).not.toHaveAttribute('data-in-app');
    expect(shown('/pricing')).toBeGreaterThan(0);
    expect(shown('/signup')).toBeGreaterThan(0);
    expect(hrefs()).toContain('/login');
    expect(hrefs()).not.toContain('/login?source=app');
  });

  it('source=app: en-tete sans tarifs ni inscription, connexion garde source=app', () => {
    visit('?source=app');
    render(header());
    expect(document.documentElement).toHaveAttribute('data-in-app');
    expect(shown('/pricing')).toBe(0);
    expect(shown('/signup')).toBe(0);
    expect(hrefs()).toContain('/login?source=app');
    expect(hrefs()).toContain('/support');
  });

  it('pied de page: temoin /pricing visible, masque en mode app, /legal reste', async () => {
    const footer = await Footer();
    const { unmount } = render(
      withIntl(
        <>
          <InAppMode />
          {footer}
        </>,
      ),
    );
    expect(shown('/pricing')).toBeGreaterThan(0);
    unmount();
    visit('?source=app');
    render(
      withIntl(
        <>
          <InAppMode />
          {footer}
        </>,
      ),
    );
    expect(shown('/pricing')).toBe(0);
    expect(shown('/legal')).toBeGreaterThan(0);
  });

  it('persistance: le mode app survit a la navigation sans parametre', () => {
    visit('?source=app');
    render(header()).unmount();
    document.documentElement.removeAttribute('data-in-app');
    visit('');
    render(header());
    expect(document.documentElement).toHaveAttribute('data-in-app');
    expect(shown('/pricing')).toBe(0);
    expect(hrefs()).toContain('/login?source=app');
  });

  it('legal (HideInApp): temoin lien present, mot seul en mode app', () => {
    const page = (
      <HideInApp inApp="mot seul">
        <a href="/pricing">Lien</a>
      </HideInApp>
    );
    const first = render(page);
    expect(screen.getByText('Lien')).toBeInTheDocument();
    first.unmount();
    visit('?source=app');
    render(page);
    expect(screen.queryByText('Lien')).toBeNull();
    expect(screen.getByText('mot seul')).toBeInTheDocument();
  });
});
