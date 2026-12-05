import { describe, it, expect } from 'vitest';
import {
  MAIN,
  CATALOGUE,
  MARKETING,
  GESTION,
  ANALYSE,
  SHELL_NAV_SECTIONS,
  buildVisibleNav,
  sectionLeaves,
} from '../shell-nav';
import { getHiddenNav } from '@/lib/segment-features';
import { canOpenAdminSubPath } from '@/lib/auth/admin-route-permissions';
import { getEffectiveLevels } from '@/lib/permissions';
import type { Poste } from '@/types/permission.types';

// Les trois sections (Service, Carte, Gestion) regroupent les MEMES pages que
// l'ancienne liste plate: aucune perdue, aucune nouvelle exposee. Les extras
// (Reglages = action, Aide = /support) sortent du jeu de pages et ne comptent pas
// parmi les feuilles comparees ici.

const FLAT = [...MAIN, ...CATALOGUE, ...MARKETING, ...GESTION, ...ANALYSE];
const paths = (items: { path: string }[]) => items.map((i) => i.path).sort();

describe('sections de la barre laterale: les memes pages que la liste plate', () => {
  it('les feuilles des sections sont exactement l union des cinq listes', () => {
    expect(paths(sectionLeaves(SHELL_NAV_SECTIONS))).toEqual(paths(FLAT));
  });

  it('aucune page n apparait deux fois', () => {
    const leaves = paths(sectionLeaves(SHELL_NAV_SECTIONS));
    expect(new Set(leaves).size).toBe(leaves.length);
  });

  it('les ardoises sont une page de Commandes, avec la permission de leur route', () => {
    expect(MAIN.map((i) => i.path)).toContain('/orders/house-accounts');
  });
});

describe('visibilite: identique a l ancien filtre plat, par poste et par type d etablissement', () => {
  const postes: Poste[] = ['owner', 'manager', 'chef', 'cook', 'waiter', 'cashier'];
  const types = [
    ['food', 'restaurant'],
    ['retail', 'boutique'],
    ['services', 'salon'],
  ] as const;

  it.each(postes.flatMap((poste) => types.map(([family, type]) => [poste, family, type] as const)))(
    '%s, %s',
    (poste, _family, type) => {
      const levels = getEffectiveLevels({ postes: [poste] });
      const { groupIds, itemPaths } = getHiddenNav(type);

      const oldFlat = FLAT.filter(
        (i) =>
          !groupIds.has(i.groupId) && !itemPaths.has(i.path) && canOpenAdminSubPath(i.path, levels),
      );
      const visible = buildVisibleNav(SHELL_NAV_SECTIONS, {
        hiddenGroupIds: groupIds,
        hiddenItemPaths: itemPaths,
        levels,
      });
      expect(paths(sectionLeaves(visible))).toEqual(paths(oldFlat));
    },
  );

  it('sans permissions (absentes), tout ce que le type d etablissement laisse est montre', () => {
    const { groupIds, itemPaths } = getHiddenNav('restaurant');
    const visible = buildVisibleNav(SHELL_NAV_SECTIONS, {
      hiddenGroupIds: groupIds,
      hiddenItemPaths: itemPaths,
    });
    expect(paths(sectionLeaves(visible))).toEqual(
      paths(FLAT.filter((i) => !groupIds.has(i.groupId) && !itemPaths.has(i.path))),
    );
  });
});

describe('dossiers', () => {
  it('un dossier dont aucun enfant n est visible disparait', () => {
    const visible = buildVisibleNav(SHELL_NAV_SECTIONS, {
      hiddenGroupIds: new Set(['marketing']),
      hiddenItemPaths: new Set(),
    });
    const folders = visible.flatMap((s) => s.entries).filter((e) => e.kind === 'folder');
    expect(folders.map((f) => f.id)).not.toContain('marketing');
  });

  it('un dossier avec un seul enfant visible devient un lien simple', () => {
    // Serveur: dans Rapports, seul "Mes ventes" reste ouvert.
    const levels = getEffectiveLevels({ postes: ['waiter'] });
    const { groupIds, itemPaths } = getHiddenNav('restaurant');
    const visible = buildVisibleNav(SHELL_NAV_SECTIONS, {
      hiddenGroupIds: groupIds,
      hiddenItemPaths: itemPaths,
      levels,
    });
    const entries = visible.flatMap((s) => s.entries);
    expect(entries.some((e) => e.kind === 'folder' && e.id === 'reports')).toBe(false);
    expect(entries.some((e) => e.kind === 'link' && e.item.path === '/my-sales')).toBe(true);
  });

  it('les extras (reglages, aide) sont gardes tels quels', () => {
    const visible = buildVisibleNav(SHELL_NAV_SECTIONS, {
      hiddenGroupIds: new Set(),
      hiddenItemPaths: new Set(),
    });
    const kinds = visible.flatMap((s) => s.entries).map((e) => e.kind);
    expect(kinds).toContain('settings');
    expect(kinds).toContain('help');
  });
});
