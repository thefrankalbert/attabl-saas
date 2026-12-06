// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup } from '@testing-library/react';

// L'element "Reglages" du menu du compte suit la meme regle que la page
// /settings (droit settings.edit), avec les vrais niveaux effectifs.

vi.mock('@/lib/offline/browser-logout-cleanup', () => ({
  prepareLogoutInBrowser: vi.fn(),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));
// Le menu Radix ne s'ouvre pas dans happy-dom: on l'aplatit.
vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuLabel: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuSeparator: () => null,
}));

import { ShellAccountMenu } from '../ShellAccountMenu';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels } from '@/lib/permissions';
import type { PermissionMap, Poste } from '@/types/permission.types';

afterEach(cleanup);

function renderMenu(poste: Poste, overrides: PermissionMap = {}) {
  const levels = getEffectiveLevels({ postes: [poste], permission_overrides: overrides });
  return render(
    <PermissionsProvider postes={[poste]} levels={levels}>
      <ShellAccountMenu
        basePath="/sites/demo/admin"
        tenantSlug="demo"
        userName="Fatou"
        userEmail="fatou@demo.test"
        initials="F"
        planName="Pro"
        planRaw="pro"
        collapsed={false}
        onOpenSettings={vi.fn()}
      />
    </PermissionsProvider>,
  );
}

const reglages = () => screen.queryByText('navSettingsShort');

describe('ShellAccountMenu: element Reglages', () => {
  it.each(['owner', 'manager'] as const)('%s le voit', (poste) => {
    renderMenu(poste);
    expect(reglages()).toBeInTheDocument();
  });

  it.each(['cashier', 'waiter'] as const)('%s ne le voit pas (temoin negatif)', (poste) => {
    renderMenu(poste);
    expect(reglages()).toBeNull();
    // "Mon compte" reste ouvert a tous.
    expect(screen.getByText('accountMenu')).toBeInTheDocument();
  });

  it('un caissier a qui settings.edit est accorde le voit', () => {
    renderMenu('cashier', { 'settings.edit': true });
    expect(reglages()).toBeInTheDocument();
  });
});
