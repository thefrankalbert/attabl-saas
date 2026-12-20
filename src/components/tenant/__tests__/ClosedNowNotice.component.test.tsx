// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import { ClosedNowNotice } from '../ClosedNowNotice';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <NextIntlClientProvider locale="fr-FR" messages={messages}>
    {children}
  </NextIntlClientProvider>
);

// Decision du proprietaire (20/12, constat D1 de l'audit du 18/12): hors
// horaires, on PREVIENT le client sans bloquer la commande.
describe('ClosedNowNotice', () => {
  it('restaurant ferme: le client est prevenu et sait qu il peut commander', () => {
    render(<ClosedNowNotice isOpen={false} />, { wrapper });
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent('Le restaurant est fermé en ce moment');
    expect(notice).toHaveTextContent('Vous pouvez quand même commander');
  });

  it('temoin negatif: restaurant ouvert, aucun message', () => {
    const { container } = render(<ClosedNowNotice isOpen />, { wrapper });
    expect(container).toBeEmptyDOMElement();
  });
});
