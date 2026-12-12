import { useTranslations } from 'next-intl';
import { useSegmentTerms } from '@/hooks/useSegmentTerms';

/** Libelle d'un type d'entite du journal; "item" prend le mot du metier du segment (plat, article, prestation); "ingredient" le mot du stock. */
export function useEntityLabel(): (type: string) => string {
  const t = useTranslations('auditLog');
  const terms = useSegmentTerms();
  return (type) => {
    if (type === 'item') return terms.item;
    if (type === 'ingredient') return terms.stockItemFull;
    const key = `entity_${type}` as Parameters<typeof t>[0];
    try {
      return t(key);
    } catch {
      return type;
    }
  };
}
