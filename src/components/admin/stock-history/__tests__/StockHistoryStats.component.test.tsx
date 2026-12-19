// @vitest-environment happy-dom
/**
 * Sans sortie, la carte affichait "-0" (et "+0" sans entree) : constate au
 * navigateur le 2026-12-12 (lot C stock). Zero s'ecrit 0, sans signe.
 */
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'fr-FR',
}));

import StockHistoryStats from '@/components/admin/stock-history/StockHistoryStats';

describe('StockHistoryStats', () => {
  it('zero entree et zero sortie : 0 sans signe', () => {
    render(<StockHistoryStats stats={{ additions: 0, removals: 0, uniqueIngredients: 0 }} />);
    expect(screen.queryByText('-0')).not.toBeInTheDocument();
    expect(screen.queryByText('+0')).not.toBeInTheDocument();
    expect(screen.getAllByText('0')).toHaveLength(3);
  });

  it('temoin : des mouvements gardent leur signe', () => {
    render(<StockHistoryStats stats={{ additions: 12, removals: 3, uniqueIngredients: 2 }} />);
    expect(screen.getByText('+12')).toBeInTheDocument();
    expect(screen.getByText('-3')).toBeInTheDocument();
  });

  it('les decimales s ecrivent a la francaise (63,903 et non 63.903)', () => {
    render(<StockHistoryStats stats={{ additions: 0, removals: 63.903, uniqueIngredients: 1 }} />);
    expect(screen.getByText('-63,903')).toBeInTheDocument();
  });
});
