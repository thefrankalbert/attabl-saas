// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';

const nav = vi.hoisted(() => ({ pathname: '/sites/resto/admin' }));
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useParams: () => ({ site: 'resto' }),
}));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('@/hooks/useNavLabels', () => ({ useNavLabels: () => ({ itemLabel: (k: string) => k }) }));

import { AdminBreadcrumbs } from '../AdminBreadcrumbs';

function renderAt(pathname: string) {
  nav.pathname = pathname;
  return render(<AdminBreadcrumbs />);
}

describe('AdminBreadcrumbs: page courante toujours visible', () => {
  it('tableau de bord: rien', () => {
    const { container } = renderAt('/sites/resto/admin');
    expect(container).toBeEmptyDOMElement();
  });

  it('profondeur 1: libelle de la page seul, sans icone Accueil', () => {
    renderAt('/sites/resto/admin/orders');
    expect(screen.getByText('navOrders')).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByLabelText('navDashboard')).not.toBeInTheDocument();
  });

  it('profondeur 2: ancetres masques sous lg, page courante toujours visible', () => {
    renderAt('/sites/resto/admin/orders/0a1b2c3d-0000-4000-8000-000000000000');
    const current = screen.getByText('#0A1B2C3D');
    expect(current).toHaveAttribute('aria-current', 'page');
    expect(current.closest('li')).not.toHaveClass('hidden');
    expect(screen.getByText('navOrders').closest('li')).toHaveClass('hidden', 'lg:inline-flex');
    expect(screen.getByLabelText('navDashboard').closest('li')).toHaveClass('hidden');
    // Sous lg: un seul lien retour vers le parent direct.
    const retour = screen.getByLabelText('navOrders');
    expect(retour).toHaveAttribute('href', '/sites/resto/admin/orders');
    expect(retour.closest('li')).toHaveClass('lg:hidden');
  });
  it('sous-domaine (URL visible /admin/...): la page courante est rendue, liens sans /sites', () => {
    renderAt('/admin/orders/0a1b2c3d-0000-4000-8000-000000000000');
    expect(screen.getByText('#0A1B2C3D')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('navOrders').closest('a')).toHaveAttribute('href', '/admin/orders');
  });

  it('sous-domaine, tableau de bord: rien', () => {
    const { container } = renderAt('/admin');
    expect(container).toBeEmptyDOMElement();
  });
});
