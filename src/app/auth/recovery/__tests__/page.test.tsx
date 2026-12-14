// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';

// Audit securite du 2026-12-13 (L4-B5): la page intermediaire du lien de
// recuperation ne consomme rien; son bouton poste le jeton vers /auth/callback.

vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string) => key,
}));
vi.mock('@/components/auth/AuthShell', () => ({
  AuthShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/auth/AuthCard', () => ({
  AuthCard: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import RecoveryLinkPage from '../page';

async function rendre(params: { token_hash?: string }) {
  const ui = await RecoveryLinkPage({ searchParams: Promise.resolve(params) });
  return render(ui);
}

describe('page /auth/recovery', () => {
  it('affiche un bouton qui POSTE le jeton vers /auth/callback', async () => {
    const { container } = await rendre({ token_hash: 'abc' });

    const form = container.querySelector('form');
    expect(form).toHaveAttribute('method', 'post');
    expect(form).toHaveAttribute('action', '/auth/callback');
    expect(container.querySelector('input[name="token_hash"]')).toHaveValue('abc');
    expect(container.querySelector('input[name="type"]')).toHaveValue('recovery');
    expect(screen.getByRole('button', { name: 'continueButton' })).toHaveAttribute(
      'type',
      'submit',
    );
  });

  it('sans jeton: aucun formulaire, un lien pour en demander un nouveau', async () => {
    const { container } = await rendre({});

    expect(container.querySelector('form')).toBeNull();
    expect(screen.getByText('invalidTitle')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'newLink' })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
  });

  it('jeton demesure: aucun formulaire', async () => {
    const { container } = await rendre({ token_hash: 'a'.repeat(257) });
    expect(container.querySelector('form')).toBeNull();
  });
});
