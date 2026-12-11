// @vitest-environment happy-dom
import { describe, it, expect, afterEach, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ServiceTableCard, type ServiceTableCardLabels } from '../ServiceTableCard';
import type { ServiceTableVM } from '../service.types';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels } from '@/lib/permissions';
import type { PermissionMap, Poste } from '@/types/permission.types';

// X13: la page /service est ouverte a tous, mais assigner ou liberer un serveur
// exige settings.edit (plan de salle, actions/assignments.ts). Le bouton
// "liberer" etait offert a tous, et le serveur refusait ensuite.

const actor: { poste: Poste; overrides: PermissionMap } = { poste: 'manager', overrides: {} };
const NOW = new Date('2026-12-08T12:00:00Z').getTime();
const vm = {
  table: { id: 't1', table_number: '5', display_name: null, capacity: 4 },
  zone: undefined,
  status: 'occupied',
  assignment: { id: 'a1', table_id: 't1', server_id: 's1' },
  since: new Date(NOW - 42 * 60_000).toISOString(),
} as unknown as ServiceTableVM;

const labels: ServiceTableCardLabels = {
  free: 'free',
  occupied: 'occupied',
  reserved: 'reserved',
  cleaning: 'cleaning',
  seatsShort: 'pl',
  dropServerHint: 'drop',
  noServerAssigned: 'nobody',
  release: 'Liberer',
  releaseAria: 'release',
  tableAria: (name) => `table ${name}`,
  sinceMinutes: (min) => `depuis ${min} min`,
};

function renderCard(
  over: {
    onRelease?: () => void;
    onDrop?: (t: string, s: string) => void;
    vm?: ServiceTableVM;
  } = {},
) {
  const noop = () => {};
  return render(
    <PermissionsProvider
      postes={[actor.poste]}
      levels={getEffectiveLevels({ postes: [actor.poste], permission_overrides: actor.overrides })}
    >
      <ServiceTableCard
        vm={over.vm ?? vm}
        now={NOW}
        selected={false}
        dragOver={false}
        serverVM={undefined}
        labels={labels}
        onSelect={noop}
        onRelease={over.onRelease ?? noop}
        onDragOver={noop}
        onDragLeave={noop}
        onDrop={over.onDrop ?? noop}
      />
    </PermissionsProvider>,
  );
}

afterEach(() => {
  cleanup();
  actor.poste = 'manager';
  actor.overrides = {};
});

describe('ServiceTableCard - liberer une table', () => {
  it('le gerant voit le bouton liberer et il libere l assignation', () => {
    const onRelease = vi.fn();
    renderCard({ onRelease });
    fireEvent.click(screen.getByLabelText('release'));
    expect(onRelease).toHaveBeenCalledWith('a1');
  });

  it('un serveur ne le voit pas', () => {
    actor.poste = 'waiter';
    renderCard();
    expect(screen.queryByLabelText('release')).toBeNull();
  });

  it('un serveur a qui le proprietaire donne settings.edit le voit', () => {
    actor.poste = 'waiter';
    actor.overrides = { 'settings.edit': true };
    renderCard();
    expect(screen.getByLabelText('release')).toBeInTheDocument();
  });

  it('un gerant a qui on a retire settings.edit ne le voit pas', () => {
    actor.overrides = { 'settings.edit': false };
    renderCard();
    expect(screen.queryByLabelText('release')).toBeNull();
  });
});

describe('ServiceTableCard - deposer un serveur', () => {
  const free = { ...vm, status: 'free', assignment: undefined, since: undefined } as ServiceTableVM;

  it('le gerant depose un serveur: la carte demande l assignation', () => {
    const onDrop = vi.fn();
    renderCard({ vm: free, onDrop });
    expect(screen.getByText('drop')).toBeInTheDocument();
    fireEvent.drop(screen.getByLabelText('table 5'), {
      dataTransfer: { getData: () => 's1' },
    });
    expect(onDrop).toHaveBeenCalledWith('t1', 's1');
  });

  it('un serveur sans droit ne voit pas la zone de depot et son depot est ignore', () => {
    actor.poste = 'waiter';
    const onDrop = vi.fn();
    renderCard({ vm: free, onDrop });
    expect(screen.queryByText('drop')).toBeNull();
    expect(screen.getByText('nobody')).toBeInTheDocument();
    fireEvent.drop(screen.getByLabelText('table 5'), {
      dataTransfer: { getData: () => 's1' },
    });
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('une table occupee affiche depuis combien de temps, sans que le bouton ne deborde', () => {
    renderCard();
    expect(screen.getByText('depuis 42 min')).toBeInTheDocument();
    // Le bouton est dans sa propre ligne: frere de la ligne "depuis", pas dedans.
    const since = screen.getByText('depuis 42 min');
    expect(since.contains(screen.getByLabelText('release'))).toBe(false);
  });
});
