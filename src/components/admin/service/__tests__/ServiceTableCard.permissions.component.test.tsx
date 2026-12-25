// @vitest-environment happy-dom
import { describe, it, expect, afterEach, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { ServiceTableCard } from '../ServiceTableCard';
import type { ServiceServerVM, ServiceTableVM } from '../service.types';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels } from '@/lib/permissions';
import type { PermissionMap, Poste } from '@/types/permission.types';

// X13: la page /service est ouverte a tous, mais assigner ou liberer un serveur
// exige settings.edit (plan de salle, actions/assignments.ts). Le bouton
// "liberer" etait offert a tous, et le serveur refusait ensuite.

const actor: { poste: Poste; overrides: PermissionMap } = { poste: 'manager', overrides: {} };
const vm = {
  table: { id: 't1', table_number: '5', display_name: null, capacity: 4 },
  zone: undefined,
  status: 'occupied',
  assignment: { id: 'a1', table_id: 't1', server_id: 's1' },
  since: undefined,
} as unknown as ServiceTableVM;

const server = { server: { full_name: 'Awa Traore' } } as unknown as ServiceServerVM;

const labels = {
  free: 'free',
  occupied: 'occupied',
  reserved: 'reserved',
  cleaning: 'cleaning',
  seatsShort: 'pl',
  emptyServerDropHint: 'drop',
  emptyServerCleaningHint: 'clean',
  emptyServerReserved: 'res',
  sinceSince: 'since',
  releaseAria: 'release',
};

function renderCard(
  card: ServiceTableVM = vm,
  handlers: { onSelect?: (id: string) => void; onRelease?: (id: string) => void } = {},
) {
  const noop = () => {};
  return render(
    <NextIntlClientProvider locale="fr-FR" timeZone="Africa/Ndjamena">
      <PermissionsProvider
        postes={[actor.poste]}
        levels={getEffectiveLevels({
          postes: [actor.poste],
          permission_overrides: actor.overrides,
        })}
      >
        <ServiceTableCard
          vm={card}
          serverVM={server}
          selected={false}
          dragOver={false}
          labels={labels}
          onSelect={handlers.onSelect ?? noop}
          onRelease={handlers.onRelease ?? noop}
          onDragOver={noop}
          onDragLeave={noop}
          onDrop={noop}
        />
      </PermissionsProvider>
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  actor.poste = 'manager';
  actor.overrides = {};
});

describe('ServiceTableCard - liberer une table', () => {
  it("l'arrivee est affichee a l'heure du restaurant", () => {
    renderCard({ ...vm, since: '2026-12-25T23:05:00Z' });
    expect(screen.getByText('00:05')).toBeInTheDocument();
  });

  it('le gerant voit le bouton liberer', () => {
    renderCard();
    expect(screen.getByLabelText('release')).toBeInTheDocument();
  });

  it('le bouton liberer n est pas imbrique dans un autre element interactif', () => {
    renderCard();
    const release = screen.getByLabelText('release');
    expect(release.parentElement?.closest('button, a, [role="button"]')).toBeNull();
  });

  it('cliquer la carte la selectionne; cliquer Liberer ne la selectionne pas', () => {
    const onSelect = vi.fn();
    const onRelease = vi.fn();
    renderCard(vm, { onSelect, onRelease });
    fireEvent.click(screen.getByRole('button', { name: /^5, / }));
    expect(onSelect).toHaveBeenCalledWith('t1');
    fireEvent.click(screen.getByLabelText('release'));
    expect(onRelease).toHaveBeenCalledWith('a1');
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('le nom de la carte porte les places; le serveur est dans sa description', () => {
    renderCard();
    const card = screen.getByRole('button', { name: /^5, / });
    expect(card).toHaveAccessibleName('5, 4 pl, occupied');
    expect(card).toHaveAccessibleDescription(/Awa/);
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

describe('ServiceTableCard - serveur affecte a une table libre (TZ-02)', () => {
  const free = { ...vm, status: 'free' } as unknown as ServiceTableVM;

  it('montre le serveur, pas le message "deposer un serveur"', () => {
    renderCard(free);
    expect(screen.getByText('Awa')).toBeInTheDocument();
    expect(screen.queryByText('drop')).toBeNull();
  });

  it('temoin: une table libre sans affectation garde le message', () => {
    renderCard({ ...free, assignment: undefined } as unknown as ServiceTableVM);
    expect(screen.getByText('drop')).toBeInTheDocument();
    expect(screen.queryByText('Awa')).toBeNull();
  });
});
