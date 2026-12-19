// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';

// Audit securite du 2026-12-13 (L4-B5, M-1, I-1): la page intermediaire du lien
// de recuperation ne consomme rien. Le jeton arrive dans le FRAGMENT #t=, est
// efface de l'adresse, et part dans le CORPS du POST vers /auth/callback.

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock('@/components/auth/AuthShell', () => ({
  AuthShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/auth/AuthCard', () => ({
  AuthCard: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/auth/AuthFormSkeleton', () => ({
  AuthFormSkeleton: () => <div data-testid="skeleton" />,
}));

import RecoveryLinkPage from '../page';

function ouvrir(hash: string) {
  window.history.replaceState(null, '', `/auth/recovery${hash}`);
  return render(<RecoveryLinkPage />);
}

describe('page /auth/recovery', () => {
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('lit le jeton du fragment et le POSTE dans le corps vers /auth/callback', async () => {
    const { container } = ouvrir('#t=abc');

    const button = await screen.findByRole('button', { name: 'continueButton' });
    expect(button).toHaveAttribute('type', 'submit');
    const form = container.querySelector('form');
    expect(form).toHaveAttribute('method', 'post');
    expect(form).toHaveAttribute('action', '/auth/callback');
    expect(container.querySelector('input[name="token_hash"]')).toHaveValue('abc');
    expect(container.querySelector('input[name="type"]')).toHaveValue('recovery');
  });

  it('efface le fragment de la barre d adresse apres lecture', async () => {
    ouvrir('#t=abc');
    await screen.findByRole('button', { name: 'continueButton' });
    expect(window.location.hash).toBe('');
    expect(window.location.href).not.toContain('abc');
  });

  it('fragment de format inconnu: efface de l adresse, etat invalide affiche', async () => {
    const { container } = ouvrir('#token_hash=x&type=recovery');
    expect(await screen.findByText('invalidTitle')).toBeInTheDocument();
    expect(container.querySelector('form')).toBeNull();
    expect(window.location.hash).toBe('');
    expect(window.location.href).not.toContain('token_hash');
  });

  it('TEMOIN: un jeton en ?token_hash= n est pas lu', async () => {
    const { container } = ouvrir('?token_hash=abc');
    expect(await screen.findByText('invalidTitle')).toBeInTheDocument();
    expect(container.querySelector('form')).toBeNull();
  });

  it('sans jeton: aucun formulaire, un lien pour en demander un nouveau', async () => {
    const { container } = ouvrir('');
    expect(await screen.findByText('invalidTitle')).toBeInTheDocument();
    expect(container.querySelector('form')).toBeNull();
    expect(screen.getByRole('link', { name: 'newLink' })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
  });

  it('jeton demesure: aucun formulaire', async () => {
    const { container } = ouvrir(`#t=${'a'.repeat(257)}`);
    expect(await screen.findByText('invalidTitle')).toBeInTheDocument();
    expect(container.querySelector('form')).toBeNull();
  });
});
