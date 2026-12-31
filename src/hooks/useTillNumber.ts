import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fetchRestaurantDayStart } from '@/lib/service-day';
import {
  msUntilNextDay,
  readStoredDayStart,
  readTillNumber,
  writeTillNumber,
} from '@/lib/pos/till-number';

/** Numero local de la caisse, remis a 1 a chaque journee de service du restaurant. */
export function useTillNumber(tenantId: string) {
  const dayStart = useRef<number | null>(null);
  const [tillNumber, setTillNumber] = useState(() =>
    typeof window === 'undefined'
      ? 1
      : readTillNumber(tenantId, readStoredDayStart(tenantId), Date.now()),
  );

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    // Relit le numero, puis encore a la bascule : une caisse reste ouverte la nuit.
    const follow = (start: number) => {
      clearTimeout(timer);
      dayStart.current = start;
      setTillNumber(readTillNumber(tenantId, start, Date.now()));
      timer = setTimeout(() => follow(start), msUntilNextDay(start, Date.now()));
    };
    dayStart.current = readStoredDayStart(tenantId);
    if (dayStart.current !== null) follow(dayStart.current);
    void fetchRestaurantDayStart(createClient(), tenantId)
      .then((start) => {
        if (cancelled || !start) return;
        const now = Date.now();
        const number = readTillNumber(tenantId, start.getTime(), now);
        writeTillNumber(tenantId, number, start.getTime(), now);
        follow(start.getTime());
      })
      .catch(() => {
        // Hors ligne : la derniere bascule connue continue de servir.
      });

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [tenantId]);

  const advance = useCallback(() => {
    const now = Date.now();
    const next = readTillNumber(tenantId, dayStart.current, now) + 1;
    writeTillNumber(tenantId, next, dayStart.current, now);
    setTillNumber(next);
  }, [tenantId]);

  return { tillNumber, advance };
}
