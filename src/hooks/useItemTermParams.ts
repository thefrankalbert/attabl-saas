import { useMemo } from 'react';
import { useSegmentTerms } from '@/hooks/useSegmentTerms';

/**
 * Parametres ICU `item` / `items` (en minuscules) pour les compteurs
 * ("# {item}" / "# {items}"): plat, article ou prestation selon le segment.
 */
export function useItemTermParams(): { item: string; items: string } {
  const terms = useSegmentTerms();
  return useMemo(
    () => ({ item: terms.item.toLowerCase(), items: terms.items.toLowerCase() }),
    [terms.item, terms.items],
  );
}
