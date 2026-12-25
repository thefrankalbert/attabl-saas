// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import { SupportWhatsappButton } from '../SupportWhatsappButton';

describe('SupportWhatsappButton', () => {
  it('ouvre la conversation WhatsApp du support, avec un nom lisible', () => {
    render(
      <NextIntlClientProvider locale="fr-FR" messages={fr}>
        <SupportWhatsappButton />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole('link', { name: /WhatsApp/ })).toHaveAttribute(
      'href',
      expect.stringContaining('wa.me/22665565411'),
    );
  });
});
