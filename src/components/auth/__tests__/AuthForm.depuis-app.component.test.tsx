// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';

/** Audit E1b: ouverte depuis l'app (?source=app), /login n'appelle pas a l'inscription. */
vi.mock('@marsidev/react-turnstile', () => ({ Turnstile: () => null }));
const state = vi.hoisted(() => ({ fromApp: false }));
vi.mock('../useAuthForm', () => ({
  useAuthForm: (mode: 'login' | 'signup') => ({
    fromApp: state.fromApp,
    isConfirmed: false,
    isAccountDeleted: false,
    urlError: '',
    loading: false,
    oauthLoading: null,
    error: '',
    email: '',
    setEmail: vi.fn(),
    password: '',
    setPassword: vi.fn(),
    restaurant: '',
    setRestaurant: vi.fn(),
    showPassword: false,
    setShowPassword: vi.fn(),
    confirmationSent: false,
    emailUndelivered: false,
    resendRequested: false,
    resending: false,
    resendCooldown: 0,
    honeypotRef: { current: null },
    cfToken: '',
    setCfToken: vi.fn(),
    turnstileSiteKey: '',
    handleOAuthLogin: vi.fn(),
    handleSubmit: vi.fn(),
    handleResendConfirmation: vi.fn(),
    isLogin: mode === 'login',
  }),
}));

import { AuthForm } from '../AuthForm';

function show(mode: 'login' | 'signup') {
  render(
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      <AuthForm mode={mode} />
    </NextIntlClientProvider>,
  );
}

describe('AuthForm: lien d inscription depuis l app', () => {
  beforeEach(() => {
    state.fromApp = false;
  });

  it('temoin: connexion web, le lien vers /signup est la', () => {
    show('login');
    expect(document.querySelector('a[href="/signup"]')).not.toBeNull();
  });

  it('connexion ouverte depuis l app: aucun lien vers /signup', () => {
    state.fromApp = true;
    show('login');
    expect(screen.queryByText(/Pas encore de compte/)).toBeNull();
    expect(document.querySelector('a[href="/signup"]')).toBeNull();
  });
});
