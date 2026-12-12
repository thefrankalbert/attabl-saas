import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { useSegmentTerms } from '@/hooks/useSegmentTerms';
import { getStockTermParams } from '@/lib/segment-terms';

type Translator = ReturnType<typeof useTranslations>;

/** `useTranslations` that also passes the segment's stock words ({stockItem}...) to every message. */
export function useStockTranslations(namespace: string) {
  const t = useTranslations(namespace);
  const terms = useSegmentTerms();
  return useCallback(
    (key: string, values?: Parameters<Translator>[1]) =>
      t(key, { ...getStockTermParams(terms), ...values }),
    [t, terms],
  );
}
