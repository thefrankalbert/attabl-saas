// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ServicePlanRoom, type ServicePlanRoomLabels } from '../ServicePlanRoom';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels } from '@/lib/permissions';
import type { ServiceTableVM } from '../service.types';
import type { Zone } from '@/types/admin.types';

// Plan de salle: le deplacement d'une table s'ecrit au MEME format et sous la MEME cle
// qu'avant la refonte (localStorage, positions en pixels, coin haut gauche).

const KEY = 'attabl:service-plan:tenant-1:z1';
const NOW = Date.now();
const zone = { id: 'z1', name: 'Salle' } as Zone;
const tables = [
  {
    table: { id: 't1', table_number: '1', display_name: 'S1', capacity: 2 },
    zone,
    status: 'free',
    assignment: undefined,
    since: undefined,
  },
] as unknown as ServiceTableVM[];

const labels: ServicePlanRoomLabels = {
  free: 'Libre',
  occupied: 'Occupee',
  reserved: 'Occupee',
  cleaning: 'Occupee',
  seatsShort: 'couv.',
  minShort: 'min',
  tableAria: (name) => `Table ${name}`,
  editModeHint: 'Mode edition',
  resetLayout: 'Reinitialiser',
};

Object.assign(Element.prototype, {
  hasPointerCapture: () => true,
  setPointerCapture: () => undefined,
  releasePointerCapture: () => undefined,
});
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

function renderRoom(editMode: boolean, onSelect = vi.fn()) {
  render(
    <PermissionsProvider
      postes={['manager']}
      levels={getEffectiveLevels({ postes: ['manager'], permission_overrides: {} })}
    >
      <ServicePlanRoom
        tenantId="tenant-1"
        zone={zone}
        tables={tables}
        now={NOW}
        selectedId={null}
        dragOverId={null}
        editMode={editMode}
        labels={labels}
        onSelect={onSelect}
        onDragOver={() => {}}
        onDragLeave={() => {}}
        onDrop={() => {}}
      />
    </PermissionsProvider>,
  );
  return onSelect;
}

beforeEach(() => {
  window.localStorage.clear();
  // happy-dom ne fait aucune mise en page: le plan mesure 800 x 400 px.
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 800 });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 400 });
});
afterEach(cleanup);

describe('ServicePlanRoom', () => {
  it('place une table jamais deplacee sur la grille par defaut', () => {
    renderRoom(false);
    expect(screen.getByRole('button', { name: 'Table S1, Libre' })).toHaveStyle({
      left: '24px',
      top: '24px',
    });
  });

  it('hors mode edition, toucher une table l ouvre', () => {
    const onSelect = renderRoom(false);
    fireEvent.click(screen.getByRole('button', { name: 'Table S1, Libre' }));
    expect(onSelect).toHaveBeenCalledWith('t1');
  });

  it('en mode edition, glisser une table sauvegarde sa position en pixels', () => {
    const onSelect = renderRoom(true);
    const table = screen.getByRole('button', { name: 'Table S1, Libre' });
    fireEvent.pointerDown(table, { pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(table, { pointerId: 1, clientX: 160, clientY: 130 });
    fireEvent.pointerUp(table, { pointerId: 1, clientX: 160, clientY: 130 });
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? '{}')).toEqual({
      t1: { x: 84, y: 54 },
    });
    // Le geste de deplacement ne vaut pas toucher: pas d'ouverture du detail.
    fireEvent.click(table);
    expect(onSelect).not.toHaveBeenCalled();
    expect(table).toHaveStyle({ left: '84px', top: '54px' });
  });

  it('un simple appui en mode edition n ecrit rien (seuil de deplacement)', () => {
    renderRoom(true);
    const table = screen.getByRole('button', { name: 'Table S1, Libre' });
    fireEvent.pointerDown(table, { pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerUp(table, { pointerId: 1, clientX: 100, clientY: 100 });
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it('reinitialiser efface les positions sauvegardees', () => {
    window.localStorage.setItem(KEY, JSON.stringify({ t1: { x: 300, y: 200 } }));
    renderRoom(true);
    expect(screen.getByRole('button', { name: 'Table S1, Libre' })).toHaveStyle({ left: '300px' });
    fireEvent.click(screen.getByRole('button', { name: 'Reinitialiser' }));
    expect(window.localStorage.getItem(KEY)).toBeNull();
    expect(screen.getByRole('button', { name: 'Table S1, Libre' })).toHaveStyle({ left: '24px' });
  });
});
