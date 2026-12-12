// @vitest-environment happy-dom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

vi.mock('next-intl', () => ({
  useLocale: () => 'fr-FR',
  useTranslations: () => (k: string) => (k === 'pickDate' ? 'Choisir une date' : k),
}));

import { DatePickerField } from '@/components/ui/date-picker-field';

afterEach(() => cleanup());

function ouvrir(onChange = vi.fn()) {
  render(<DatePickerField value="2026-12-15" onChange={onChange} />);
  fireEvent.click(screen.getByRole('button'));
  const nav = screen
    .getAllByRole('button')
    .filter((b) => /mois|month/i.test(b.getAttribute('aria-label') ?? ''));
  return { previous: nav[0], next: nav[1], onChange };
}

describe('Selecteur de date: fleches de mois', () => {
  it('les fleches sont dans une barre ancree en haut (pas au milieu de la grille)', () => {
    const { previous, next } = ouvrir();
    const bar = previous.parentElement as HTMLElement;
    expect(bar).toBe(next.parentElement);
    expect(bar.className).toContain('top-0');
    expect(bar.className).toContain('justify-between');
  });

  // Comportement seulement: happy-dom n'a pas de mise en page, ce test passe aussi sur l'ancien code.
  // La preuve de la position des fleches est le hit-test navigateur (elementFromPoint) de la PR.
  it('comportement: mois suivant change le mois, aucune date choisie, le calendrier reste ouvert', () => {
    const { previous, next, onChange } = ouvrir();
    expect(screen.getByText(/^d.cembre 2026$/i)).toBeTruthy();
    fireEvent.click(next);
    expect(screen.getByText(/^janvier 2027$/i)).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('grid')).toBeTruthy();
    fireEvent.click(previous);
    fireEvent.click(previous);
    expect(screen.getByText(/^novembre 2026$/i)).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('les libelles des fleches sont en francais', () => {
    const { previous, next } = ouvrir();
    expect(previous.getAttribute('aria-label')).toBe('Aller au mois précédent');
    expect(next.getAttribute('aria-label')).toBe('Aller au mois suivant');
  });
});
