// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';

// Audit d'equipe du 2026-11-27 (dashboard N2): le selecteur de periode etait
// affiche sur toutes les pages admin, mais n'agissait que sur le tableau de bord.

const nav = vi.hoisted(() => ({ pathname: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('@/components/ui/sidebar', () => ({ useSidebar: () => ({ state: 'expanded' }) }));
vi.mock('../../topbar/TopbarSearch', () => ({ TopbarSearch: () => null }));
vi.mock('../HeaderDateFilter', () => ({ HeaderDateFilter: () => <div>selecteur-periode</div> }));

import { ShellHeader } from '../ShellHeader';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels } from '@/lib/permissions';
import type { Poste } from '@/types/permission.types';

// Lot 2 : le selecteur de periode pilote des totaux d'argent, il exige reports.money.
function renderAt(pathname: string, poste: Poste = 'manager'): void {
  nav.pathname = pathname;
  render(
    <PermissionsProvider postes={[poste]} levels={getEffectiveLevels({ postes: [poste] })}>
      <ShellHeader onToggleSidebar={vi.fn()} isDark={false} onToggleTheme={vi.fn()} />
    </PermissionsProvider>,
  );
}

describe('ShellHeader: selecteur de periode', () => {
  it.each(['/sites/resto/admin', '/sites/resto/admin/', '/admin'])('affiche sur %s', (p) => {
    renderAt(p);
    expect(screen.getByText('selecteur-periode')).toBeInTheDocument();
  });

  it.each(['/sites/resto/admin/categories', '/admin/orders'])('absent sur %s', (p) => {
    renderAt(p);
    expect(screen.queryByText('selecteur-periode')).not.toBeInTheDocument();
  });

  it.each(['waiter', 'cashier', 'chef', 'cook'] as const)(
    'sans reports.money (%s), le selecteur est absent meme sur le tableau de bord',
    (poste) => {
      renderAt('/sites/resto/admin', poste);
      expect(screen.queryByText('selecteur-periode')).not.toBeInTheDocument();
    },
  );

  it('avec reports.money donne par reglage, un serveur voit le selecteur (temoin)', () => {
    nav.pathname = '/sites/resto/admin';
    render(
      <PermissionsProvider
        postes={['waiter']}
        levels={getEffectiveLevels({
          postes: ['waiter'],
          permission_overrides: { 'reports.money': true },
        })}
      >
        <ShellHeader onToggleSidebar={vi.fn()} isDark={false} onToggleTheme={vi.fn()} />
      </PermissionsProvider>,
    );
    expect(screen.getByText('selecteur-periode')).toBeInTheDocument();
  });
});
