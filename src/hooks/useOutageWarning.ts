import { useCallback, useEffect, useRef } from 'react';
import { logger } from '@/lib/logger';

export const OUTAGE_WARNING_DELAY_MS = 60_000;

/**
 * A realtime cut that recovers by itself is not worth a report: warn only if the
 * channel is not back 60 s after the first failure, once per outage. `key`
 * identifies the channel: when it changes (or on unmount) the outage is forgotten.
 */
export function useOutageWarning(key: string) {
  // Stays set after it has fired, until `up`: one warning per outage.
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const up = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
  }, []);

  const down = useCallback((message: string) => {
    timer.current ??= setTimeout(() => logger.warn(message), OUTAGE_WARNING_DELAY_MS);
  }, []);

  useEffect(() => up, [key, up]);

  return { up, down };
}
