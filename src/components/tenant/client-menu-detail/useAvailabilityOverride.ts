'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { logger } from '@/lib/logger';

/**
 * Realtime availability overrides. A Map (not a "disabled" Set) so it can force
 * an item BOTH ways over its server-rendered value: an item that was unavailable
 * at page load must be able to flip back to available live, which a one-way
 * disabled-set cannot express.
 */
export function useAvailabilityOverride(
  tenantId: string,
  itemsByCategory: { items: { id: string }[] }[],
) {
  const [availabilityOverride, setOverride] = useState<Map<string, boolean>>(() => new Map());
  const itemsRef = useRef(itemsByCategory);
  useEffect(() => {
    itemsRef.current = itemsByCategory;
  });
  // Changes received live while a read is running: newer than what it returns.
  const liveRef = useRef(new Map<string, boolean>());
  // Only the last read counts; unmount or another restaurant discards it.
  const readRef = useRef(0);
  useEffect(
    () => () => {
      readRef.current += 1;
    },
    [tenantId],
  );

  const applyChange = useCallback((id: string, isAvailable: boolean) => {
    liveRef.current.set(id, isAvailable);
    setOverride((prev) => new Map(prev).set(id, isAvailable));
  }, []);

  /**
   * Reads availability from the database. Dropping the overrides would not do:
   * the server menu payload is cached and could bring a sold-out dish back.
   */
  const resyncAvailability = useCallback(async () => {
    const read = ++readRef.current;
    const live = new Map<string, boolean>();
    liveRef.current = live;
    try {
      const { data, error } = await createClient()
        .from('menu_items')
        .select('id')
        .eq('tenant_id', tenantId)
        .eq('is_available', false);
      if (read !== readRef.current) return;
      if (error || !data) {
        logger.warn('Menu availability resync failed', { error });
        return;
      }
      const soldOut = new Set((data as { id: string }[]).map((row) => row.id));
      const next = new Map(
        itemsRef.current.flatMap((c) => c.items).map((i) => [i.id, !soldOut.has(i.id)]),
      );
      live.forEach((value, id) => next.set(id, value));
      setOverride(next);
    } catch (error) {
      logger.warn('Menu availability resync failed', { error });
    }
  }, [tenantId]);

  return { availabilityOverride, applyChange, resyncAvailability };
}
