import type { Menu } from '@/types/admin.types';

export interface MenuCardPreview {
  /** Noms des premieres sous-cartes (triees par ordre d'affichage). */
  names: string[];
  /** Nombre de sous-cartes non montrees. */
  hidden: number;
  total: number;
}

/** Apercu d'une carte construit sur les sous-cartes deja chargees avec la liste (aucune requete). */
export function buildMenuCardPreview(menu: Pick<Menu, 'children'>, max = 3): MenuCardPreview {
  const sorted = [...(menu.children ?? [])].sort(
    (a, b) => (a.display_order ?? 0) - (b.display_order ?? 0),
  );
  return {
    names: sorted.slice(0, max).map((c) => c.name),
    hidden: Math.max(0, sorted.length - max),
    total: sorted.length,
  };
}
