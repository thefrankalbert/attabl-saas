// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';

const nav = vi.hoisted(() => ({ pathname: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('@/components/ui/sidebar', () => ({ useSidebar: () => ({ state: 'expanded' }) }));
vi.mock('../../topbar/TopbarSearch', () => ({ TopbarSearch: () => null }));
vi.mock('../HeaderDateFilter', () => ({ HeaderDateFilter: () => null }));

import { ShellHeader } from '../ShellHeader';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels } from '@/lib/permissions';

function renderAt(pathname: string): void {
  nav.pathname = pathname;
  render(
    <PermissionsProvider postes={['manager']} levels={getEffectiveLevels({ postes: ['manager'] })}>
      <ShellHeader
        onToggleSidebar={vi.fn()}
        isDark={false}
        title={<span>fil-ariane</span>}
        establishmentType="restaurant"
      />
    </PermissionsProvider>,
  );
}

describe('ShellHeader: titre de page', () => {
  it('tableau de bord: h1 avec le libelle, sans fil d Ariane', () => {
    renderAt('/sites/resto/admin');
    expect(screen.getByRole('heading', { level: 1, name: 'navDashboard' })).toBeInTheDocument();
    expect(screen.queryByText('fil-ariane')).not.toBeInTheDocument();
  });

  it('autre page (temoin): fil d Ariane, pas de h1', () => {
    renderAt('/sites/resto/admin/orders');
    expect(screen.getByText('fil-ariane')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
  });
});
