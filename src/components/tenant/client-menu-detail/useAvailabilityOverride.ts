'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { logger } from '@/lib/logger';

const RESYNC_ATTEMPTS = 3;
const RESYNC_RETRY_MS = 3000;

/** The dish with its live availability. Same object when nothing changed. */
export function withLiveAvailability<T extends { id: string; is_available?: boolean }>(
  item: T,
  override: ReadonlyMap<string, boolean>,
): T {
  const live = override.get(item.id);
  return live === undefined || live === item.is_available ? item : { ...item, is_available: live };
}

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
    for (let attempt = 1; attempt <= RESYNC_ATTEMPTS; attempt += 1) {
      let rows: { id: string }[] | null = null;
      try {
        const { data, error } = await createClient()
          .from('menu_items')
          .select('id')
          .eq('tenant_id', tenantId)
          .eq('is_available', false);
        if (error) logger.warn('Menu availability resync failed', { error, attempt });
        else rows = data;
      } catch (error) {
        logger.warn('Menu availability resync failed', { error, attempt });
      }
      if (read !== readRef.current) return;
      if (rows) {
        const soldOut = new Set(rows.map((row) => row.id));
        const next = new Map(
          itemsRef.current.flatMap((c) => c.items).map((i) => [i.id, !soldOut.has(i.id)]),
        );
        live.forEach((value, id) => next.set(id, value));
        setOverride(next);
        return;
      }
      // The network is often shaky when it comes back: keep what is shown, try again.
      await new Promise((resolve) => setTimeout(resolve, RESYNC_RETRY_MS));
      if (read !== readRef.current) return;
    }
  }, [tenantId]);

  return { availabilityOverride, applyChange, resyncAvailability };
}
