// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import { hasNativeCaptchaChannel, sendCaptchaTokenToApp } from '../mobile-captcha-bridge';

const turnstile = vi.hoisted(() => ({ onSuccess: null as null | ((t: string) => void) }));
vi.mock('@marsidev/react-turnstile', () => ({
  Turnstile: (props: { onSuccess: (t: string) => void }) => {
    turnstile.onSuccess = props.onSuccess;
    return null;
  },
}));

import { MobileCaptcha } from '../MobileCaptcha';

type Win = Window & { webkit?: unknown };

function installChannel(postMessage: (t: string) => void): void {
  (window as Win).webkit = { messageHandlers: { attablCaptcha: { postMessage } } };
}

afterEach(() => {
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
});
