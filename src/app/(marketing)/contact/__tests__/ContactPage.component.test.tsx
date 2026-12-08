// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import en from '@/messages/en-US.json';
import ContactPage from '../page';

// Action serveur: hors sujet ici, et elle tire des dependances serveur.
vi.mock('@/app/actions/contact', () => ({ actionSubmitContactForm: vi.fn() }));

describe('ContactPage', () => {
  afterEach(cleanup);

  it.each([
    ['fr-FR', fr],
    ['en-US', en],
  ])('affiche le numero du support sans cle manquante (%s)', (locale, messages) => {
    const onError = vi.fn();
    render(
      <NextIntlClientProvider locale={locale} messages={messages} onError={onError}>
        <ContactPage />
      </NextIntlClientProvider>,
    );
    expect(onError).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: /\+226 65 56 54 11/ })).toHaveAttribute(
      'href',
      'tel:+22665565411',
    );
  });
});
