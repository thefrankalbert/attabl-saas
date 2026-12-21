// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import { ConfirmationSentScreen } from '../ConfirmationSentScreen';

/**
 * Screen after signup. When the confirmation email could not leave, nothing on
 * it may say or suggest that it did: title, sentence, instructions, success
 * icon, "can't find the email" line and the photo sentence all change. After a
 * resend, the server never says whether it was delivered, so the screen only
 * says a new email was requested.
 */
const scene = vi.hoisted(() => ({ value: null as string | null }));
vi.mock('../auth-scenes', () => ({
  setAuthSceneOverride: (s: string | null) => {
    if (s !== null) scene.value = s;
  },
}));

const t = fr.auth.confirm;

function show(props: { emailUndelivered: boolean; resendRequested: boolean }) {
  return render(
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      <ConfirmationSentScreen
        email="chef@exemple.test"
        resending={false}
        resendCooldown={0}
        onResend={vi.fn()}
        {...props}
      />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  scene.value = null;
});

describe('ConfirmationSentScreen', () => {
  it('email sent: says it was sent, with the link instructions', () => {
    show({ emailUndelivered: false, resendRequested: false });
    expect(screen.getByRole('heading', { name: t.title })).toBeInTheDocument();
    expect(screen.getByText(t.sentTo)).toBeInTheDocument();
    expect(screen.getByText(t.instructions)).toBeInTheDocument();
    expect(screen.getByText(t.spamHint, { exact: false })).toBeInTheDocument();
    expect(screen.queryByText(t.deliveryWarning)).not.toBeInTheDocument();
    expect(scene.value).toBe('confirm');
  });

  it('email not sent: nothing claims it left', () => {
    const { container } = show({ emailUndelivered: true, resendRequested: false });
    expect(screen.getByRole('heading', { name: t.undeliveredTitle })).toBeInTheDocument();
    expect(screen.getByText(t.undeliveredTo)).toBeInTheDocument();
    expect(screen.getByText(t.deliveryWarning)).toBeInTheDocument();
    for (const claim of [t.title, t.sentTo, t.instructions, t.resentTo]) {
      expect(screen.queryByText(claim)).not.toBeInTheDocument();
    }
    expect(screen.queryByText(t.spamHint, { exact: false })).not.toBeInTheDocument();
    expect(container.querySelector('.bg-\\[var\\(--ok-bg\\)\\]')).toBeNull();
    expect(screen.getByRole('button', { name: t.resendButton })).toBeEnabled();
    expect(scene.value).toBe('confirmUndelivered');
  });

  it('after a resend: says a new email was requested, never that it was delivered', () => {
    show({ emailUndelivered: true, resendRequested: true });
    expect(screen.getByRole('heading', { name: t.title })).toBeInTheDocument();
    expect(screen.getByText(t.resentTo)).toBeInTheDocument();
    expect(screen.getByText(t.resentSupport)).toBeInTheDocument();
    expect(screen.queryByText(t.sentTo)).not.toBeInTheDocument();
    expect(screen.queryByText(t.deliveryWarning)).not.toBeInTheDocument();
    expect(scene.value).toBe('confirm');
  });

  it('a resend after a normal send keeps the screen without a support line', () => {
    show({ emailUndelivered: false, resendRequested: true });
    expect(screen.getByText(t.resentTo)).toBeInTheDocument();
    expect(screen.queryByText(t.resentSupport)).not.toBeInTheDocument();
  });

  it('every scene sentence exists in both languages', async () => {
    const en = (await import('@/messages/en-US.json')).default;
    for (const key of ['confirm', 'confirmUndelivered'] as const) {
      expect(fr.authShell.phrases[key]).toBeTruthy();
      expect(en.authShell.phrases[key]).toBeTruthy();
    }
  });
});
