// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import ServiceManager from '../ServiceManager';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels } from '@/lib/permissions';
import type { Poste } from '@/types/permission.types';

// Page "Salle et service": bascule Grille / Plan, detail de table dans une Sheet,
// depot d'un serveur sur une table = assignation. Reseau et temps reel simules.

const assignMutate = vi.fn();
const releaseMutate = vi.fn();

const zones = [
  {
    id: 'z1',
    name: 'Salle',
    description: null,
    tables: [
      {
        id: 't1',
        table_number: '1',
        display_name: 'S1',
        capacity: 2,
        is_active: true,
        zone_id: 'z1',
      },
      {
        id: 't2',
        table_number: '2',
        display_name: 'S2',
        capacity: 6,
        is_active: true,
        zone_id: 'z1',
      },
    ],
  },
  {
    id: 'z2',
    name: 'Terrasse',
    description: null,
    tables: [
      {
        id: 't3',
        table_number: '3',
        display_name: 'T1',
        capacity: 4,
        is_active: true,
        zone_id: 'z2',
      },
    ],
  },
];
const servers = [
  { id: 's1', full_name: 'Aicha Ndiaye', is_active: true, postes: ['waiter'] },
  { id: 's2', full_name: 'Ali Mahamat', is_active: true, postes: ['waiter'] },
];
// S2 est occupee, servie par Aicha depuis 42 minutes.
const assignments = [
  {
    id: 'a1',
    table_id: 't2',
    server_id: 's1',
    started_at: new Date(Date.now() - 42 * 60_000).toISOString(),
  },
];

vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
vi.mock('@/lib/pos/release-stale-tables', () => ({
  releaseStaleTablesThrottled: async () => undefined,
}));
vi.mock('@/services/service-manager.service', () => ({
  createServiceManagerService: () => ({
    loadDashboard: async () => ({ zones, servers, readyOrders: [], openSessions: [] }),
    listOpenSessions: async () => [],
  }),
}));
vi.mock('@/services/order.service', () => ({
  createOrderService: () => ({
    listReadyOrdersToday: async () => [],
    getCurrentOrderForTable: async () => null,
  }),
}));
vi.mock('@/hooks/useRealtimeSubscription', () => ({ useRealtimeSubscription: () => undefined }));
vi.mock('@/hooks/useContextualShortcuts', () => ({ useContextualShortcuts: () => undefined }));
vi.mock('@/hooks/queries/useAssignments', () => ({
  useAssignments: () => ({ data: assignments }),
}));
vi.mock('@/hooks/mutations/useAssignment', () => ({
  useAssignServer: () => ({ mutate: assignMutate }),
  useReleaseAssignment: () => ({ mutate: releaseMutate }),
}));
vi.mock('@/app/actions/orders', () => ({ actionUpdateOrderStatus: vi.fn() }));
vi.mock('@/app/actions/table-release', () => ({ actionReleaseTable: vi.fn() }));
vi.mock('@/app/actions/table-reassign', () => ({ actionReassignOrderTable: vi.fn() }));

// Radix (ScrollArea, Select, Dialog) a besoin de ces API que happy-dom ne fournit pas.
Object.assign(Element.prototype, {
  hasPointerCapture: () => false,
  setPointerCapture: () => undefined,
  releasePointerCapture: () => undefined,
  scrollIntoView: () => undefined,
});
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

let poste: Poste = 'manager';

async function setup() {
  render(
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      <PermissionsProvider
        postes={[poste]}
        levels={getEffectiveLevels({ postes: [poste], permission_overrides: {} })}
      >
        <ServiceManager tenantId="tenant-1" currency="XAF" />
      </PermissionsProvider>
    </NextIntlClientProvider>,
  );
  // Le chargement initial est asynchrone: on attend la premiere carte de table.
  await screen.findByRole('button', { name: 'Table S1' });
}

beforeEach(() => {
  poste = 'manager';
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ServiceManager - bascule Grille / Plan', () => {
  it('affiche la grille par defaut, puis le plan, puis revient a la grille', async () => {
    await setup();
    // Grille: une carte par table, zone de depot du serveur sur la table libre.
    expect(screen.getAllByText(fr.service.dropServerHint).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Table S1, / })).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: fr.service.planMode }));
    // Plan: une table par bouton rond ou carre, nommee avec son statut.
    expect(screen.getByRole('button', { name: 'Table S1, Libre' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Table S2, Occupée' })).toBeInTheDocument();
    expect(screen.queryByText(fr.service.dropServerHint)).toBeNull();
    expect(screen.getByRole('button', { name: fr.service.editLayout })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: fr.service.gridMode }));
    expect(screen.getByRole('button', { name: 'Table S1' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: fr.service.editLayout })).toBeNull();
  });

  it('les onglets de salle filtrent les tables avec leurs compteurs', async () => {
    await setup();
    expect(screen.getByRole('tab', { name: /Terrasse/ })).toHaveTextContent('0/1');
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Terrasse/ }), { button: 0 });
    fireEvent.click(screen.getByRole('tab', { name: /Terrasse/ }));
    expect(screen.queryByRole('button', { name: 'Table S1' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Table T1' })).toBeInTheDocument();
  });
});

describe('ServiceManager - detail de la table', () => {
  it('toucher une carte de la grille ouvre le detail dans une Sheet', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Table S2' }));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText(`${fr.service.tableLabel} S2`)).toBeInTheDocument();
    expect(within(sheet).getByText(fr.service.assignedServerSection)).toBeInTheDocument();
    expect(within(sheet).getByText(fr.service.orderEmpty)).toBeInTheDocument();
    // Table occupee: on peut liberer l'assignation depuis le detail.
    fireEvent.click(within(sheet).getByRole('button', { name: fr.service.release }));
    expect(releaseMutate).toHaveBeenCalledWith({ assignmentId: 'a1', tableId: 't2' });
  });

  it('toucher une table du plan ouvre le meme detail', async () => {
    await setup();
    fireEvent.click(screen.getByRole('radio', { name: fr.service.planMode }));
    fireEvent.click(screen.getByRole('button', { name: 'Table S1, Libre' }));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText(`${fr.service.tableLabel} S1`)).toBeInTheDocument();
    // Table libre sans serveur: le gerant peut en choisir un.
    expect(
      within(sheet).getByRole('combobox', { name: fr.service.selectServer }),
    ).toBeInTheDocument();
  });

  it('en mode edition du plan, toucher une table ne l ouvre pas', async () => {
    await setup();
    fireEvent.click(screen.getByRole('radio', { name: fr.service.planMode }));
    fireEvent.click(screen.getByRole('button', { name: fr.service.editLayout }));
    fireEvent.click(screen.getByRole('button', { name: 'Table S1, Libre' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: fr.service.exitEditLayout })).toBeInTheDocument();
  });
});

describe('ServiceManager - assignation par depot', () => {
  it('deposer un serveur sur une carte appelle l assignation', async () => {
    await setup();
    fireEvent.drop(screen.getByRole('button', { name: 'Table S1' }), {
      dataTransfer: { getData: () => 's2' },
    });
    expect(assignMutate).toHaveBeenCalledWith({ tableId: 't1', serverId: 's2' });
  });

  it('deposer un serveur sur une table du plan appelle la meme assignation', async () => {
    await setup();
    fireEvent.click(screen.getByRole('radio', { name: fr.service.planMode }));
    fireEvent.drop(screen.getByRole('button', { name: 'Table T1, Libre' }), {
      dataTransfer: { getData: () => 's1' },
    });
    expect(assignMutate).toHaveBeenCalledWith({ tableId: 't3', serverId: 's1' });
  });

  it('sans le droit, le depot est ignore et rien n est offert', async () => {
    poste = 'waiter';
    await setup();
    fireEvent.drop(screen.getByRole('button', { name: 'Table S1' }), {
      dataTransfer: { getData: () => 's2' },
    });
    expect(assignMutate).not.toHaveBeenCalled();
    expect(screen.queryByText(fr.service.dropServerHint)).toBeNull();
    expect(screen.queryByLabelText(fr.service.releaseAssignment)).toBeNull();
  });
});
