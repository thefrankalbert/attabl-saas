// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import { SidebarProvider } from '@/components/ui/sidebar';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels } from '@/lib/permissions';
import { canOpenAdminSubPath } from '@/lib/auth/admin-route-permissions';
import type { PermissionMap, Poste } from '@/types/permission.types';
import { ShellSidebar } from '../ShellSidebar';

// Barre laterale en trois sections: memes liens que l'ancienne liste plate pour
// chaque poste et type d'etablissement, dossiers qui s'ouvrent sur la page active,
// marqueur de troncature voulue seulement en mode icone.

const nav = vi.hoisted(() => ({ pathname: '/sites/demo/admin', search: '' }));
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

beforeAll(() => {
  // happy-dom n'implemente pas ResizeObserver, utilise par Radix.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(cleanup);

function renderSidebar(options: {
  poste?: Poste;
  type?: string;
  pathname?: string;
  search?: string;
  open?: boolean;
  overrides?: PermissionMap;
}) {
  const {
    poste = 'owner',
    type = 'restaurant',
    pathname = '/sites/demo/admin',
    search = '',
    open = true,
    overrides = {},
  } = options;
  nav.pathname = pathname;
  nav.search = search;
  const levels = getEffectiveLevels({ postes: [poste], permission_overrides: overrides });
  return render(
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      <PermissionsProvider postes={[poste]} levels={levels}>
        <SidebarProvider open={open}>
          <ShellSidebar
            basePath="/sites/demo/admin"
            tenant={{
              name: 'Demo',
              slug: 'demo',
              establishment_type: type,
              subscription_plan: 'starter',
            }}
            navPermissions={levels}
            onOpenSettings={vi.fn()}
            isDark={false}
            onToggleTheme={vi.fn()}
          />
        </SidebarProvider>
      </PermissionsProvider>
    </NextIntlClientProvider>,
  );
}

const link = (name: RegExp | string) => screen.queryByRole('link', { name });

describe('ShellSidebar: sections et permissions', () => {
  it('proprietaire, restaurant: trois sections, dossiers, reglages et aide', () => {
    renderSidebar({});
    for (const section of ['Service', 'Carte', 'Gestion']) {
      expect(
        screen.getByText(section, { selector: '[data-slot="sidebar-group-label"]' }),
      ).toBeInTheDocument();
    }
    expect(link('Tableau de bord')).toBeInTheDocument();
    expect(link('Caisse')).toBeInTheDocument();
    expect(link('Cuisine')).toBeInTheDocument();
    expect(link('Salle et service')).toBeInTheDocument();
    expect(link('QR codes')).toBeInTheDocument();
    for (const folder of [
      'Commandes',
      'Menus et articles',
      'Marketing',
      'Stock et recettes',
      'Rapports',
    ]) {
      expect(screen.getByRole('button', { name: folder })).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'Réglages' })).toBeInTheDocument();
    expect(link('Support')).toBeInTheDocument();
    expect(link(/Nouvelle commande/)).toHaveAttribute('href', '/sites/demo/admin/pos');
  });

  it('le dossier de la page active est ouvert (Commandes: toutes, ardoises)', () => {
    renderSidebar({ pathname: '/sites/demo/admin/orders/house-accounts' });
    expect(link('Toutes les commandes')).toBeInTheDocument();
    const ardoises = link('Ardoises');
    expect(ardoises).toHaveAttribute('href', '/sites/demo/admin/orders/house-accounts');
    expect(ardoises).toHaveAttribute('data-active', 'true');
    // Un autre dossier reste ferme.
    expect(link('Annonces')).toBeNull();
  });

  it('Commandes > En cours: lien filtre, actif seulement avec ?status=active', () => {
    renderSidebar({ pathname: '/sites/demo/admin/orders' });
    const all = link('Toutes les commandes');
    const inProgress = link('En cours');
    expect(inProgress).toHaveAttribute('href', '/sites/demo/admin/orders?status=active');
    expect(all).toHaveAttribute('data-active', 'true');
    expect(inProgress).toHaveAttribute('data-active', 'false');
  });

  it('Commandes > En cours est actif quand l adresse porte le filtre', () => {
    renderSidebar({ pathname: '/sites/demo/admin/orders', search: 'status=active' });
    expect(link('En cours')).toHaveAttribute('data-active', 'true');
    expect(link('Toutes les commandes')).toHaveAttribute('data-active', 'false');
  });

  it('cuisinier: ni caisse, ni commandes, ni rapports, ni bouton Nouvelle commande', () => {
    renderSidebar({ poste: 'cook' });
    expect(link('Cuisine')).toBeInTheDocument();
    expect(link('Caisse')).toBeNull();
    expect(link(/Nouvelle commande/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Commandes' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rapports' })).toBeNull();
  });

  it('serveur: "Mes ventes" seul dans Rapports devient un lien simple, pas Rapports', () => {
    renderSidebar({ poste: 'waiter' });
    expect(link('Mes ventes')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rapports' })).toBeNull();
    expect(link('Rapports')).toBeNull();
  });

  it('salon (services): ni cuisine ni salle, vocabulaire du metier', () => {
    renderSidebar({ type: 'salon' });
    expect(link('Cuisine')).toBeNull();
    expect(link('Atelier')).toBeNull();
    expect(link('Salle et service')).toBeNull();
    expect(screen.getByRole('button', { name: 'Prestations et offres' })).toBeInTheDocument();
    expect(
      screen.getByText('Catalogue', { selector: '[data-slot="sidebar-group-label"]' }),
    ).toBeInTheDocument();
    // Pas de fiches techniques: le dossier de stock s'appelle "Stock".
    expect(screen.getByRole('button', { name: 'Stock' })).toBeInTheDocument();
  });

  it('boutique (retail): le dossier de stock parle de compositions', () => {
    renderSidebar({ type: 'boutique' });
    expect(screen.getByRole('button', { name: 'Stock et compositions' })).toBeInTheDocument();
    expect(link('Cuisine')).toBeNull();
  });
});

describe('ShellSidebar: Reglages suit la garde de la page /settings', () => {
  const reglages = () => screen.queryByRole('button', { name: 'Réglages' });

  it.each(['owner', 'manager'] as const)('%s voit Reglages', (poste) => {
    renderSidebar({ poste });
    expect(reglages()).toBeInTheDocument();
  });

  it('un caissier a qui settings.edit est accorde par personne voit Reglages', () => {
    renderSidebar({ poste: 'cashier', overrides: { 'settings.edit': true } });
    expect(reglages()).toBeInTheDocument();
  });

  it('un gerant a qui settings.edit est retire ne voit pas Reglages', () => {
    renderSidebar({ poste: 'manager', overrides: { 'settings.edit': false } });
    expect(reglages()).toBeNull();
  });

  it.each(['cashier', 'waiter', 'cook'] as const)('%s ne voit pas Reglages', (poste) => {
    renderSidebar({ poste });
    expect(reglages()).toBeNull();
  });

  it.each(['owner', 'manager', 'cashier', 'waiter', 'cook'] as const)(
    '%s: aucun lien visible ne mene a une page refusee',
    (poste) => {
      renderSidebar({ poste });
      const levels = getEffectiveLevels({ postes: [poste] });
      const hrefs = screen
        .getAllByRole('link')
        .map((a) => a.getAttribute('href') ?? '')
        .filter((h) => h.startsWith('/sites/demo/admin'));
      expect(hrefs.length).toBeGreaterThan(0);
      for (const href of hrefs) {
        expect(canOpenAdminSubPath(href.replace('/sites/demo/admin', ''), levels)).toBe(true);
      }
    },
  );
});

describe('ShellSidebar: troncature voulue seulement en mode icone', () => {
  // Le menu du compte porte son propre marqueur (nom long): on ne mesure que la navigation.
  const markedInNav = (container: HTMLElement) =>
    container.querySelectorAll('[data-sidebar="content"] [data-troncature-voulue]').length +
    container.querySelectorAll('[data-sidebar="header"] a [data-troncature-voulue]').length;

  it('deploye: aucun libelle de la navigation n est marque (ils doivent tenir en entier)', () => {
    const { container } = renderSidebar({ open: true });
    const content = container.querySelector('[data-sidebar="content"]') as HTMLElement;
    expect(within(content).getByText('Tableau de bord')).not.toHaveAttribute(
      'data-troncature-voulue',
    );
    expect(markedInNav(container)).toBe(0);
  });

  it('mode icone: les libelles masques sont marques', () => {
    const { container } = renderSidebar({ open: false });
    expect(markedInNav(container)).toBeGreaterThan(0);
  });
});
