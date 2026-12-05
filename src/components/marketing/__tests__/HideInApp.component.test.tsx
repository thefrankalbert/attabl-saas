// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';

/** Audit E1b: ouvertes depuis l'app (?source=app), les pages marketing n'appellent ni aux tarifs ni a l'inscription. */
const state = vi.hoisted(() => ({ query: '' }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(state.query),
  usePathname: () => '/support',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));

import { HideInApp } from '../HideInApp';
import Header from '../Header';

const links = () => Array.from(document.querySelectorAll('a')).map((a) => a.getAttribute('href'));

describe('HideInApp', () => {
  beforeEach(() => {
    state.query = '';
  });

  it('temoin: visiteur normal, le contenu est la', () => {
    render(<HideInApp>Tarifs</HideInApp>);
    expect(screen.getByText('Tarifs')).toBeInTheDocument();
  });

  it('source=app: contenu retire, remplacement affiche', () => {
    state.query = 'source=app';
    render(<HideInApp inApp="mot seul">Lien</HideInApp>);
    expect(screen.queryByText('Lien')).toBeNull();
    expect(screen.getByText('mot seul')).toBeInTheDocument();
  });

  it('en-tete: temoin /pricing et /signup presents, absents avec source=app', () => {
    const show = () =>
      render(
        <NextIntlClientProvider locale="fr-FR" messages={fr}>
          <Header />
        </NextIntlClientProvider>,
      );
    const { unmount } = show();
    expect(links()).toContain('/pricing');
    expect(links()).toContain('/signup');
    unmount();
    state.query = 'source=app';
    show();
    expect(links()).not.toContain('/pricing');
    expect(links()).not.toContain('/signup');
    expect(links()).toContain('/support');
  });
});
