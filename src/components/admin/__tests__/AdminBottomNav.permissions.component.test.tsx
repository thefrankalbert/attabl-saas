// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { AdminBottomNav } from '../AdminBottomNav';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels } from '@/lib/permissions';
import type { PermissionCode, Poste } from '@/types/permission.types';

// X8: la barre du bas etait une liste fixe par role, sans controle de
// permission: le caissier et le chef avaient "Analyse" (refuse), le serveur
// la caisse (alors refusee). Elle suit maintenant les permissions effectives,
// reglages du proprietaire compris.

vi.mock('next/navigation', () => ({ usePathname: () => '/sites/resto/admin' }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

function renderNav(
  poste: Poste | Poste[],
  overrides: Partial<Record<PermissionCode, boolean>> = {},
) {
  const postes = Array.isArray(poste) ? poste : [poste];
  const levels = getEffectiveLevels({ postes, permission_overrides: overrides });
  return render(
    <PermissionsProvider postes={postes} levels={levels}>
      <AdminBottomNav basePath="/sites/resto/admin" />
    </PermissionsProvider>,
  );
}

function hrefOf(label: string): string | null {
  return screen.getByText(label).closest('a')?.getAttribute('href') ?? null;
}

describe('AdminBottomNav - permissions effectives', () => {
  it('caissier: Analyse (Mes ventes + Caisse) porte le nom de section et mene a "Mes ventes"', () => {
    renderNav('cashier');
    expect(hrefOf('secGestion')).toBe('/sites/resto/admin/my-sales');
    expect(screen.getByText('navPos')).toBeInTheDocument();
  });

  // Lot 3 : la Caisse (compter) est rangee dans Analyse : le caissier sans
  // reports.own garde ce groupe ; sans compter ni reports.own, plus rien.
  it('caissier sans reports.own: Analyse reste (la Caisse)', () => {
    renderNav('cashier', { 'reports.own': false });
    // Une seule page ouverte dans le groupe : il porte le nom de cette page.
    expect(hrefOf('navCashRegister')).toBe('/sites/resto/admin/cash-register');
    expect(screen.queryByText('navMySales')).toBeNull();
  });

  it('caissier sans reports.own ni cash.count: pas d Analyse (aucune page ouverte)', () => {
    renderNav('cashier', { 'reports.own': false, 'cash.count': false });
    expect(screen.queryByText('secGestion')).toBeNull();
    expect(screen.queryByText('navMySales')).toBeNull();
    expect(screen.queryByText('navCashRegister')).toBeNull();
  });

  it('serveur: la caisse, decision du 2026-11-09', () => {
    renderNav('waiter');
    expect(screen.getByText('navPos')).toBeInTheDocument();
  });

  it('serveur a qui le proprietaire retire la prise de commande: plus de lien', () => {
    renderNav('waiter', { 'orders.take': false });
    expect(screen.queryByText('navPos')).toBeNull();
  });

  it('chef: Analyse mene aux rapports de la carte (reports.menu), page qu il peut ouvrir', () => {
    renderNav('chef');
    expect(hrefOf('secGestion')).toBe('/sites/resto/admin/reports');
  });

  it('cuisinier (sans reports.menu): Analyse mene a une page qu il peut ouvrir, pas aux rapports', () => {
    renderNav('cook');
    expect(hrefOf('secGestion')).toBe('/sites/resto/admin/stock-history');
  });

  // Audits (regression B8, conformite B1): en cumul, la barre prenait les
  // onglets du PREMIER poste. Chef + caissier perdait la caisse, caissier +
  // serveur perdait le service.
  it('cumul chef + caissier: la caisse ET la cuisine sont la', () => {
    renderNav(['chef', 'cashier']);
    expect(screen.getByText('navPos')).toBeInTheDocument();
    expect(screen.getByText(/productionKds/)).toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(5);
  });

  it('temoin: le chef seul n a pas la caisse, le caissier seul n a pas la cuisine', () => {
    const chef = renderNav('chef');
    expect(screen.queryByText('navPos')).toBeNull();
    chef.unmount();
    renderNav('cashier');
    expect(screen.queryByText(/productionKds/)).toBeNull();
  });

  it('cumul caissier + serveur: l onglet service reste', () => {
    renderNav(['cashier', 'waiter']);
    expect(screen.getByText('navServiceHall')).toBeInTheDocument();
    expect(screen.getByText('navPos')).toBeInTheDocument();
    expect(screen.getAllByRole('link').length).toBeLessThanOrEqual(5);
  });

  // Cahier des charges, section 5: l'ecran de cuisine exige `kitchen.track`.
  it('equipier a qui le proprietaire retire kitchen.track: plus d onglet cuisine', () => {
    renderNav('crew', { 'kitchen.track': false });
    expect(screen.queryByText(/productionKds/)).toBeNull();
  });

  it('gerant: Analyse mene aux rapports', () => {
    renderNav('manager');
    expect(hrefOf('secGestion')).toBe('/sites/resto/admin/reports');
  });
});
