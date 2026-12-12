// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { fr } from 'date-fns/locale';

import { Calendar } from '@/components/ui/calendar';

afterEach(() => cleanup());

describe('Calendar (shadcn): fleches de mois', () => {
  it('les fleches sont dans la barre de navigation ancree en haut, pas au milieu de la grille', () => {
    render(<Calendar mode="single" locale={fr} defaultMonth={new Date(2026, 11, 1)} />);
    const [previous, next] = screen.getAllByRole('button').slice(0, 2);
    const nav = previous.parentElement as HTMLElement;
    expect(nav).toBe(next.parentElement);
    expect(nav.className).toContain('top-0');
    expect(nav.className).toContain('justify-between');
  });

  it('la navigation change de mois et reste en francais', () => {
    render(<Calendar mode="single" locale={fr} defaultMonth={new Date(2026, 11, 1)} />);
    expect(screen.getByText(/d.cembre 2026/i)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button')[1]);
    expect(screen.getByText(/janvier 2027/i)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button')[0]);
    fireEvent.click(screen.getAllByRole('button')[0]);
    expect(screen.getByText(/novembre 2026/i)).toBeTruthy();
  });
});
