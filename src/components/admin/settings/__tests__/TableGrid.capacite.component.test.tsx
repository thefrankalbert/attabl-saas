// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { TableGrid } from '../TableGrid';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

/**
 * Defaut 6 (Le Restaurant, 18/12) : une table a 9 places affichait une case
 * vide, la liste ne proposait que 1-8, 10, 12, 14, 16, 20.
 */
function renderGrid(capacity: number) {
  const noop = vi.fn();
  render(
    <TableGrid
      selectedZone={{ id: 'z1', name: 'Salle', prefix: 'SAL', venue_id: 'v1', display_order: 0 }}
      tablesLoading={false}
      tables={[
        {
          id: 't1',
          zone_id: 'z1',
          table_number: 'SAL-1',
          display_name: 'SAL-1',
          capacity,
          is_active: true,
        },
      ]}
      editingTableId={null}
      editingDisplayName=""
      onAddTables={noop}
      onDeleteTable={noop}
      onEditingDisplayNameChange={noop}
      onSaveTableName={noop}
      onCancelEditTable={noop}
      onStartEditTable={noop}
      onUpdateCapacity={noop}
      onToggleActive={noop}
      onCreateZone={noop}
    />,
  );
}

describe('TableGrid : capacite affichee (defaut 6)', () => {
  it.each([9, 11, 17])('une table a %i places affiche sa valeur', (capacity) => {
    renderGrid(capacity);
    expect(screen.getByRole('combobox', { name: 'capacity SAL-1' })).toHaveTextContent(
      String(capacity),
    );
  });
});
