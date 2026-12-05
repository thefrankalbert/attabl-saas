'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { getSegmentFamily } from '@/lib/segment-terms';
import type { ShellNavFolder, ShellNavSectionId } from '@/components/admin/shell/shell-nav';

/** Cle de la barre laterale -> mot du metier (namespace `segment.<famille>`). */
const SEGMENT_NAV_LABELS: Record<string, string> = {
  navDishes: 'items',
  navKitchen: 'productionKds',
  navRecipes: 'recipes',
  navMenus: 'catalogShort',
};

/** Une destination, un seul mot: la page des salles s'appelle "Salle et service" partout. */
const NAV_LABEL_ALIASES: Record<string, string> = {
  navService: 'navServiceHall',
};

/** "Cuisine (KDS)" / "Caisse (POS)": le mot seul, comme dans la barre laterale. */
const stripSuffix = (value: string) => value.replace(/\s*\([^)]*\)$/, '');

/**
 * Libelles de navigation, UNE seule source pour la barre laterale, la palette de
 * commandes et la barre du bas: vocabulaire du metier, suffixes (KDS)/(POS)
 * retires, "Salle et service", titres des sections Service / Carte (ou
 * Catalogue) / Gestion.
 */
export function useNavLabels(establishmentType?: string) {
  const t = useTranslations('sidebar');
  const tSeg = useTranslations('segment');
  const family = getSegmentFamily(establishmentType);

  return useMemo(() => {
    const itemLabel = (labelKey: string): string => {
      const alias = NAV_LABEL_ALIASES[labelKey];
      if (alias) return t(alias);
      const segmentKey = SEGMENT_NAV_LABELS[labelKey];
      return stripSuffix(segmentKey ? tSeg(`${family}.${segmentKey}`) : t(labelKey));
    };

    const sectionLabel = (id: ShellNavSectionId): string =>
      id === 'service'
        ? t('sectionService')
        : id === 'carte'
          ? tSeg(`${family}.sectionCatalog`)
          : t('secGestion');

    const folderLabel = (folder: ShellNavFolder): string => {
      if (folder.id === 'catalog') return tSeg(`${family}.catalogFolder`);
      if (folder.id === 'stock') {
        const hasRecipes = folder.children.some((c) => c.path === '/recipes');
        return hasRecipes ? tSeg(`${family}.stockFolder`) : t('navStockFolderNoRecipes');
      }
      return t(folder.labelKey);
    };

    return { family, itemLabel, sectionLabel, folderLabel };
  }, [t, tSeg, family]);
}
