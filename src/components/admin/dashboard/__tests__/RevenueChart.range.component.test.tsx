// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import { RevenueChart } from '../RevenueChart';

const labels = {
  title: 'CA',
  empty: 'vide',
  surplace: 'Sur place',
  emporter: 'A emporter',
  range90d: '90j',
  range30d: '30j',
  range7d: '7j',
  rangeGroup: 'Periode',
  partialWeek: 'semaine en cours',
  weekOf: (d: string) => `Semaine du ${d}`,
};

describe('RevenueChart: choix de la periode', () => {
  it('groupe de bascules nomme, sans onglet orphelin (axe aria-valid-attr-value)', () => {
    render(
      <RevenueChart
        series={{ week: [], month: [], quarter: [] }}
        formatValue={(n) => String(n)}
        locale="fr-FR"
        labels={labels}
      />,
    );
    expect(screen.getByRole('radiogroup', { name: 'Periode' })).toBeInTheDocument();
    // Temoin negatif: plus aucun role tab dont aria-controls viserait un panneau absent.
    expect(screen.queryAllByRole('tab')).toHaveLength(0);

    const week = screen.getByRole('radio', { name: '7j' });
    const quarter = screen.getByRole('radio', { name: '90j' });
    expect(quarter).toHaveAttribute('data-state', 'on');
    fireEvent.click(week);
    expect(week).toHaveAttribute('data-state', 'on');
    expect(quarter).toHaveAttribute('data-state', 'off');
    // Recliquer la valeur active ne la vide pas (type single).
    fireEvent.click(week);
    expect(week).toHaveAttribute('data-state', 'on');
  });
});
