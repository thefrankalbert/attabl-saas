// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';

const sidebar = vi.hoisted(() => ({ state: 'expanded' }));
vi.mock('next/navigation', () => ({ usePathname: () => '/sites/resto/admin/orders' }));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('@/components/ui/sidebar', () => ({ useSidebar: () => ({ state: sidebar.state }) }));
vi.mock('../../topbar/TopbarSearch', () => ({ TopbarSearch: () => null }));
vi.mock('../HeaderDateFilter', () => ({ HeaderDateFilter: () => null }));

import { ShellHeader } from '../ShellHeader';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels } from '@/lib/permissions';

function renderHeader(state: 'expanded' | 'collapsed', tenantName?: string): void {
  sidebar.state = state;
  render(
    <PermissionsProvider postes={['manager']} levels={getEffectiveLevels({ postes: ['manager'] })}>
      <ShellHeader
        onToggleSidebar={vi.fn()}
        isDark={false}
        title={<span>fil-ariane</span>}
        tenantName={tenantName}
      />
    </PermissionsProvider>,
  );
}

// Le mobile se gere en CSS: le nom est dans le DOM, masque a partir de md
// quand la barre est depliee (md:hidden) et visible partout quand elle est repliee.
describe('ShellHeader: nom du restaurant', () => {
  it('barre depliee: nom present pour mobile seulement (md:hidden), sans h1', () => {
    renderHeader('expanded', 'Chez Awa');
    const name = screen.getByText('Chez Awa');
    expect(name).toHaveClass('md:hidden');
    expect(name).toHaveAttribute('title', 'Chez Awa');
    expect(name).toHaveAttribute('data-troncature-voulue');
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('barre repliee: nom visible aussi sur ordinateur', () => {
    renderHeader('collapsed', 'Chez Awa');
    expect(screen.getByText('Chez Awa')).not.toHaveClass('md:hidden');
  });

  it('sans nom (temoin): rien d ajoute', () => {
    renderHeader('collapsed');
    expect(screen.queryByText('Chez Awa')).not.toBeInTheDocument();
    expect(screen.getByText('fil-ariane')).toBeInTheDocument();
  });
});
