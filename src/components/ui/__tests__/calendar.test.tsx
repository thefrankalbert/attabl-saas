// @vitest-environment happy-dom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

vi.mock('next-intl', () => ({ useLocale: () => 'fr-FR' }));

import { DatePickerField } from '@/components/ui/date-picker-field';

afterEach(() => cleanup());

function ouvrir() {
  render(<DatePickerField value="2026-12-15" onChange={vi.fn()} />);
  fireEvent.click(screen.getByRole('button'));
  // les deux boutons de navigation sont ceux qui precedent la grille
  const nav = screen
    .getAllByRole('button')
    .filter((b) => /month/i.test(b.getAttribute('aria-label') ?? ''));
  return nav;
}

describe('Selecteur de date: fleches de mois', () => {
  it('les fleches sont dans une barre ancree en haut (pas au milieu de la grille)', () => {
    const [previous, next] = ouvrir();
    const bar = previous.parentElement as HTMLElement;
    expect(bar).toBe(next.parentElement);
    expect(bar.className).toContain('top-0');
    expect(bar.className).toContain('justify-between');
  });

  it('suivant puis precedent change de mois, en francais', () => {
    const [previous, next] = ouvrir();
    expect(screen.getByText(/^d.cembre 2026$/i)).toBeTruthy();
    fireEvent.click(next);
    expect(screen.getByText(/^janvier 2027$/i)).toBeTruthy();
    fireEvent.click(previous);
    fireEvent.click(previous);
    expect(screen.getByText(/^novembre 2026$/i)).toBeTruthy();
  });
});
