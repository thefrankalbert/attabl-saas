// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TeamSizePicker } from '../TeamSizePicker';

const label = (size: string) => `taille ${size}`;

describe('TeamSizePicker', () => {
  it('la tranche choisie porte les couleurs lisibles (fond et texte explicites), pas celles par defaut', () => {
    render(<TeamSizePicker value="3-7" onChange={() => {}} labelledBy="x" label={label} />);
    const choisie = screen.getByRole('radio', { name: 'taille 3-7' });
    expect(choisie.getAttribute('data-state')).toBe('on');
    expect(choisie.className).toContain('data-[state=on]:bg-app-text');
    expect(choisie.className).toContain('data-[state=on]:text-app-bg');
    expect(choisie.className).toContain('data-[state=on]:hover:bg-app-text');
    // temoin negatif : le jeton "accent" par defaut (presque noir sur presque noir) n'est pas utilise
    expect(choisie.className).not.toContain('data-[state=on]:bg-accent');
  });

  it('chaque tranche est un bouton autonome : coins arrondis et bordure gauche propres', () => {
    render(<TeamSizePicker value={null} onChange={() => {}} labelledBy="x" label={label} />);
    for (const size of ['1-2', '3-7', '8+']) {
      const item = screen.getByRole('radio', { name: `taille ${size}` });
      expect(item.className).toContain('rounded-md');
      expect(item.className).toContain('data-[variant=outline]:border-l');
      expect(item.className).not.toContain('rounded-none');
    }
  });

  it('choisir une tranche appelle onChange ; recliquer le choix actif le garde', () => {
    const onChange = vi.fn();
    render(<TeamSizePicker value="8+" onChange={onChange} labelledBy="x" label={label} />);
    fireEvent.click(screen.getByRole('radio', { name: 'taille 1-2' }));
    expect(onChange).toHaveBeenCalledWith('1-2');
    onChange.mockClear();
    fireEvent.click(screen.getByRole('radio', { name: 'taille 8+' }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
