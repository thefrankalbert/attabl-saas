// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ExportFormatButtons } from '../ExportFormatButtons';

afterEach(cleanup);

describe('ExportFormatButtons', () => {
  it('PDF est le choix principal (plein, en dernier), CSV le secondaire (contour)', () => {
    render(<ExportFormatButtons label="Mes commandes" onExport={vi.fn()} />);
    const [first, second] = screen.getAllByRole('button');
    expect(first).toHaveAccessibleName('Mes commandes (CSV)');
    expect(second).toHaveAccessibleName('Mes commandes (PDF)');
    expect(second.className).toContain('bg-accent ');
    expect(first.className).not.toContain('bg-accent ');
  });

  it('chaque bouton demande son format; pendant une generation tout est bloque', () => {
    const onExport = vi.fn();
    const { rerender } = render(<ExportFormatButtons label="x" onExport={onExport} />);
    fireEvent.click(screen.getByRole('button', { name: 'x (PDF)' }));
    fireEvent.click(screen.getByRole('button', { name: 'x (CSV)' }));
    expect(onExport.mock.calls).toEqual([['pdf'], ['csv']]);

    rerender(<ExportFormatButtons label="x" onExport={onExport} busy="pdf" />);
    for (const b of screen.getAllByRole('button')) expect(b).toBeDisabled();
  });
});
