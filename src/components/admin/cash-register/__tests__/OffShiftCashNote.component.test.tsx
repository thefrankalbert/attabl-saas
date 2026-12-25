// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import OffShiftCashNote from '../OffShiftCashNote';

describe('OffShiftCashNote', () => {
  afterEach(cleanup);

  const show = (offShiftCash: number, offShiftSince: string | null = '2026-12-24T23:30:00Z') =>
    render(
      <NextIntlClientProvider locale="fr-FR" messages={messages} timeZone="Africa/Ndjamena">
        <OffShiftCashNote
          offShiftCash={offShiftCash}
          offShiftSince={offShiftSince}
          currency="XAF"
        />
      </NextIntlClientProvider>,
    );

  it("encaisse : le montant, et la date a l'heure du restaurant", () => {
    show(1000);
    const note = screen.getByText(/ont été encaissés/);
    expect(note.textContent).toMatch(/1\s000/);
    expect(note.textContent).toContain('25/12');
    expect(note.textContent).toContain('00:30');
  });

  it('rendu : un autre texte, et un montant sans signe', () => {
    show(-500);
    expect(screen.getByText(/ont été rendus/).textContent).not.toContain('-500');
  });

  it('temoin : 0, ou premiere caisse, rien ne s affiche', () => {
    expect(show(0).container).toBeEmptyDOMElement();
    cleanup();
    expect(show(1000, null).container).toBeEmptyDOMElement();
  });
});
