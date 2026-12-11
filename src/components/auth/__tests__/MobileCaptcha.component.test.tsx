// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import { hasNativeCaptchaChannel, sendCaptchaTokenToApp } from '../mobile-captcha-bridge';

const turnstile = vi.hoisted(() => ({
  onSuccess: null as null | ((t: string) => void),
  onError: null as null | (() => void),
  siteKey: '',
}));
vi.mock('@marsidev/react-turnstile', () => ({
  Turnstile: (props: { onSuccess: (t: string) => void; onError: () => void; siteKey: string }) => {
    turnstile.onSuccess = props.onSuccess;
    turnstile.onError = props.onError;
    turnstile.siteKey = props.siteKey;
    return null;
  },
}));

import { MobileCaptcha } from '../MobileCaptcha';

type Win = Window & { webkit?: unknown };

function installChannel(postMessage: (t: string) => void): void {
  (window as Win).webkit = { messageHandlers: { attablCaptcha: { postMessage } } };
}

afterEach(() => {
  vi.unstubAllEnvs();
  cleanup();
  delete (window as Win).webkit;
});

function renderPage(): void {
  render(
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      <MobileCaptcha />
    </NextIntlClientProvider>,
  );
}

describe('pont natif du captcha', () => {
  it('sans canal natif: rien n est envoye', () => {
    expect(hasNativeCaptchaChannel({})).toBe(false);
    expect(sendCaptchaTokenToApp('jeton', {})).toBe(false);
  });

  it('avec le canal: le jeton part par attablCaptcha, jamais un jeton vide', () => {
    const post = vi.fn();
    const win = { webkit: { messageHandlers: { attablCaptcha: { postMessage: post } } } };
    expect(sendCaptchaTokenToApp('', win)).toBe(false);
    expect(sendCaptchaTokenToApp('jeton', win)).toBe(true);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('jeton');
  });
});

describe('MobileCaptcha', () => {
  it('navigateur ordinaire: message simple, ni widget ni jeton', () => {
    turnstile.onSuccess = null;
    renderPage();
    expect(screen.getByText(fr.auth.mobileCaptcha.noApp)).toBeInTheDocument();
    expect(turnstile.onSuccess).toBeNull();
  });

  it('dans l application: envoie le jeton obtenu, une seule fois', async () => {
    const post = vi.fn();
    installChannel(post);
    renderPage();
    expect(await screen.findByText(fr.auth.mobileCaptcha.body)).toBeInTheDocument();
    act(() => turnstile.onSuccess?.('jeton-turnstile'));
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('jeton-turnstile');
    expect(screen.getByText(fr.auth.mobileCaptcha.done)).toBeInTheDocument();
  });

  it('cle Invisible quand elle existe, sinon la cle du site', async () => {
    installChannel(vi.fn());
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'cle-site');
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY_INVISIBLE', 'cle-invisible');
    renderPage();
    await screen.findByText(fr.auth.mobileCaptcha.body);
    expect(turnstile.siteKey).toBe('cle-invisible');
    cleanup();

    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY_INVISIBLE', '');
    renderPage();
    await screen.findByText(fr.auth.mobileCaptcha.body);
    expect(turnstile.siteKey).toBe('cle-site');
  });

  it('echec du controle dans l application: message Reessayer, jamais "Rechargez la page"', () => {
    installChannel(vi.fn());
    renderPage();
    act(() => turnstile.onError?.());
    expect(screen.getByText(fr.auth.form.securityCheckFailedNative)).toBeInTheDocument();
    expect(screen.queryByText(fr.auth.form.securityCheckFailed)).not.toBeInTheDocument();
  });

  it('lenteur dans l application: message Reessayer, jamais "rechargez la page"', () => {
    vi.useFakeTimers();
    try {
      installChannel(vi.fn());
      renderPage();
      act(() => {
        vi.advanceTimersByTime(8000);
      });
      expect(screen.getByText(fr.auth.form.securityCheckSlowNative)).toBeInTheDocument();
      expect(screen.queryByText(fr.auth.form.securityCheckSlow)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
