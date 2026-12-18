import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/**
 * False on the server AND during hydration, true afterwards. Gate anything that
 * may come from a browser-only source (persisted query cache) so the first
 * client render matches the server HTML.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
