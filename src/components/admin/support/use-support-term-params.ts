import { useMemo } from 'react';
import { useSegmentTerms } from '@/hooks/useSegmentTerms';
import { getStockTermParams } from '@/lib/segment-terms';

/**
 * Parametres ICU des guides et de la FAQ: les mots du metier du segment
 * (plat, article ou prestation, nom de l'ecran de preparation...). Chaque appel
 * `t(...)` de l'aide doit les recevoir, sinon le nom de la cle s'affiche.
 */
export function useSupportTermParams(): Record<string, string> {
  const terms = useSegmentTerms();
  return useMemo(
    () => ({
      item: terms.item.toLowerCase(),
      items: terms.items.toLowerCase(),
      worker: terms.worker.toLowerCase(),
      itemsLabel: terms.items,
      catalogsLabel: terms.catalogs,
      productionKdsLabel: terms.productionKds,
      recipesLabel: terms.recipes,
      ...getStockTermParams(terms),
    }),
    [terms],
  );
}
