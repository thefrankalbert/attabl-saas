// @vitest-environment happy-dom
import React, { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import { getEffectiveLevels } from '@/lib/permissions';
import type { AdminUser } from '@/types/admin.types';
import type { StaffPoste } from '@/types/permission.types';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/sites/demo/admin/users',
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/hooks/useConfirmDialog', () => ({
  useConfirmDialog: () => ({ confirm: vi.fn(), Dialog: null }),
}));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    isOwner: true,
    levels: getEffectiveLevels({ postes: ['owner'] }),
  }),
}));
vi.mock('@/app/actions/admin', () => ({
  actionUpdateAdminUser: vi.fn(),
  actionResetUserPassword: vi.fn(),
  actionUpdateUserEmail: vi.fn(),
}));
vi.mock('@/app/actions/manager-code', () => ({ actionClearMemberCode: vi.fn() }));
vi.mock('@/components/admin/RoleGuard', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/admin/AdminPageHeader', () => ({
  default: ({ actions }: { actions?: React.ReactNode }) => <div>{actions}</div>,
}));
vi.mock('@/components/admin/AdminModal', () => ({
  default: ({ isOpen, children }: { isOpen: boolean; children: React.ReactNode }) =>
    isOpen ? <div role="dialog">{children}</div> : null,
}));
vi.mock('@/components/admin/ListPagination', () => ({ ListPagination: () => null }));
vi.mock('@/components/admin/PlanLimitBanner', () => ({ PlanLimitBanner: () => null }));
vi.mock('@/components/features/users/UsersTable', () => ({ default: () => null }));
vi.mock('@/components/features/users/PendingInvitations', () => ({ default: () => null }));
vi.mock('@/components/features/users/LinkInviteResult', () => ({ default: () => null }));
vi.mock('@/components/features/users/UserPermissionsDialog', () => ({ default: () => null }));

// Etat reel des postes coches : les deux hooks gardent leur etat comme en production.
const state = vi.hoisted(() => ({ users: [] as unknown[] }));
vi.mock('@/hooks/useUsersData', () => ({
  useUsersData: ({ defaultInvitePostes }: { defaultInvitePostes: StaffPoste[] }) => {
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [invitePostes, setInvitePostes] = useState<StaffPoste[]>(defaultInvitePostes);
    return {
      users: state.users,
      isModalOpen,
      setIsModalOpen,
      invitePostes,
      setInvitePostes,
      inviteEmail: '',
      setInviteEmail: vi.fn(),
      inviting: false,
      handleSendInvitation: vi.fn(),
      canManageUsers: true,
      canEditPermissions: false,
      planLimitMessage: null,
      refreshInvitations: vi.fn(),
      showPlanLimit: vi.fn(),
      pendingOnly: [],
      loadingInvitations: false,
    };
  },
}));
vi.mock('@/hooks/useLinkInvitation', () => ({
  useLinkInvitation: ({ defaultPostes }: { defaultPostes: StaffPoste[] }) => {
    const [postes, setPostes] = useState<StaffPoste[]>(defaultPostes);
    return {
      firstName: '',
      setFirstName: vi.fn(),
      postes,
      setPostes,
      creating: false,
      handleCreate: vi.fn(),
    };
  },
}));
// Montre ce que le dialogue recoit : postes coches de l'onglet WhatsApp et suggestions.
vi.mock('@/components/features/users/UserForm', () => ({
  default: ({
    link,
    suggestedPostes,
  }: {
    link: { postes: StaffPoste[] };
    suggestedPostes: StaffPoste[];
  }) => (
    <div>
      <span data-testid="checked">{link.postes.join(',')}</span>
      <span data-testid="suggested">{suggestedPostes.join(',')}</span>
    </div>
  ),
}));

import UsersClient from '../UsersClient';

afterEach(() => {
  cleanup();
  state.users = [];
});

const owner = { id: 'a1', postes: ['owner'], email: 'o@x.test' } as unknown as AdminUser;
const cook = { id: 'a2', postes: ['cook'], email: 'c@x.test' } as unknown as AdminUser;

function setup(over: { users?: AdminUser[]; suggested?: StaffPoste[]; solo?: boolean } = {}) {
  const users = over.users ?? [owner];
  state.users = users;
  render(
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      <UsersClient
        tenantId="t1"
        currentAdminUserId="a1"
        initialUsers={users}
        serverListPagination={{ page: 1, pageSize: 20, total: users.length }}
        suggestedPostes={over.suggested}
        soloTeam={over.solo}
      />
    </NextIntlClientProvider>,
  );
}

describe('UsersClient : carte "equipe type" (lot 4 B)', () => {
  it('proprietaire seul avec suggestions : la carte est affichee', () => {
    setup({ suggested: ['waiter', 'cook'] });
    expect(screen.getByText('Votre équipe type')).toBeInTheDocument();
  });

  it('un clic sur Cuisinier ouvre le dialogue avec la seule case Cuisinier cochee', () => {
    setup({ suggested: ['waiter', 'cook'] });
    fireEvent.click(screen.getByRole('button', { name: /au poste Cuisinier/ }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByTestId('checked')).toHaveTextContent(/^cook$/);
    expect(screen.getByTestId('suggested')).toHaveTextContent('waiter,cook');
  });

  it('"Nouveau membre" apres un clic de carte : le defaut est recalcule (pas Cuisinier reste coche)', () => {
    setup({ suggested: ['waiter', 'cook'] });
    fireEvent.click(screen.getByRole('button', { name: /au poste Cuisinier/ }));
    fireEvent.click(screen.getByRole('button', { name: new RegExp(fr.users.newMember) }));
    expect(screen.getByTestId('checked')).toHaveTextContent(/^waiter$/);
  });

  it('temoin negatif : un autre membre est present, la carte est absente', () => {
    setup({ users: [owner, cook], suggested: ['waiter', 'cook'] });
    expect(screen.queryByText('Votre équipe type')).not.toBeInTheDocument();
  });

  it('temoin negatif : aucune suggestion et pas seul, la carte est absente', () => {
    setup({ suggested: [], solo: false });
    expect(screen.queryByText('Votre équipe type')).not.toBeInTheDocument();
    expect(screen.queryByText('Vous gérez seul')).not.toBeInTheDocument();
  });

  it('gere seul : la carte "Vous gerez seul" est affichee, sans bouton de poste', () => {
    setup({ solo: true });
    expect(screen.getByText('Vous gérez seul')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /au poste/ })).not.toBeInTheDocument();
  });
});
