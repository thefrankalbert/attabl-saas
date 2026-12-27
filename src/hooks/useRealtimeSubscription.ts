'use client';

import { useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { subscribeWithAuth } from '@/lib/supabase/realtime-auth';
import { useOutageWarning } from '@/hooks/useOutageWarning';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';

interface UseRealtimeSubscriptionOptions<T extends Record<string, unknown>> {
  /** Unique channel name */
  channelName: string;
  /** Supabase table to subscribe to */
  table: string;
  /** Postgres filter string, e.g. `tenant_id=eq.abc123` */
  filter?: string;
  /** Events to listen for. Defaults to all (*) */
  event?: 'INSERT' | 'UPDATE' | 'DELETE' | '*';
  /** Callback for INSERT events */
  onInsert?: (record: T) => void;
  /** Callback for UPDATE events */
  onUpdate?: (record: T, oldRecord: Partial<T>) => void;
  /** Callback for DELETE events */
  onDelete?: (oldRecord: Partial<T>) => void;
  /** Callback for any change (runs in addition to specific callbacks) */
  onChange?: () => void;
  /**
   * Called once the channel is back after it may have missed changes (failure,
   * network loss, re-join): read the data again.
   */
  onReconnect?: () => void;
  /** Whether subscription is active. Defaults to true */
  enabled?: boolean;
}

/**
 * Reusable Supabase Realtime subscription hook.
 * Handles subscribe/unsubscribe lifecycle and connection errors with retry.
 */
export function useRealtimeSubscription<T extends Record<string, unknown>>({
  channelName,
  table,
  filter,
  event = '*',
  onInsert,
  onUpdate,
  onDelete,
  onChange,
  onReconnect,
  enabled = true,
}: UseRealtimeSubscriptionOptions<T>) {
  // Use refs for callbacks to avoid re-subscribing on every render
  const callbacksRef = useRef({ onInsert, onUpdate, onDelete, onChange, onReconnect });
  useEffect(() => {
    callbacksRef.current = { onInsert, onUpdate, onDelete, onChange, onReconnect };
  });

  // Bumping this forces the effect to tear down and rebuild the channel. Used to
  // recover from CHANNEL_ERROR/TIMED_OUT (e.g. auth token rotated mid-session):
  // a fresh channel re-subscribes with the current token instead of staying dead.
  const [retryTick, setRetryTick] = useState(0);

  // Kept across rebuilds (retryTick), reset when the channel itself changes.
  const missedRef = useRef(false);
  const resyncTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(
    () => () => {
      missedRef.current = false;
      clearTimeout(resyncTimerRef.current);
    },
    [channelName, table, filter, event, enabled],
  );

  const { up: channelUp, down: channelDown } = useOutageWarning(
    `${channelName}|${table}|${filter}|${event}|${enabled}`,
  );

  useEffect(() => {
    if (!enabled) return;

    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let joined = false;
    let disposed = false;

    const markMissed = () => {
      missedRef.current = true;
      // A pending re-read would run while still cut off: wait for the next join.
      clearTimeout(resyncTimerRef.current);
    };

    const supabase = createClient();

    const channelConfig: {
      event: 'INSERT' | 'UPDATE' | 'DELETE' | '*';
      schema: string;
      table: string;
      filter?: string;
    } = {
      event,
      schema: 'public',
      table,
    };

    if (filter) {
      channelConfig.filter = filter;
    }

    // Join only once the user's JWT is handed to Realtime (see subscribeWithAuth).
    const unsubscribe = subscribeWithAuth(supabase, channelName, () => [
      supabase
        .channel(channelName)
        .on('postgres_changes', channelConfig, (payload: RealtimePostgresChangesPayload<T>) => {
          const {
            onInsert: ins,
            onUpdate: upd,
            onDelete: del,
            onChange: chg,
          } = callbacksRef.current;

          switch (payload.eventType) {
            case 'INSERT':
              ins?.(payload.new as T);
              break;
            case 'UPDATE':
              upd?.(payload.new as T, payload.old as Partial<T>);
              break;
            case 'DELETE':
              del?.(payload.old as Partial<T>);
              break;
          }

          chg?.();
        })
        .subscribe((status) => {
          if (disposed) return;
          if (status === 'SUBSCRIBED') {
            channelUp();
            // Back on its own: a pending rebuild would tear down this healthy channel
            // and lose the changes sent meanwhile.
            clearTimeout(reconnectTimer);
            reconnectTimer = undefined;
            // A second join of the same channel means supabase-js re-joined it.
            if (joined) missedRef.current = true;
            joined = true;
            if (!missedRef.current) return;
            clearTimeout(resyncTimerRef.current);
            resyncTimerRef.current = setTimeout(() => {
              missedRef.current = false;
              callbacksRef.current.onReconnect?.();
            }, 500);
          }
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            markMissed();
            channelDown(`Realtime channel ${channelName} still down after 60 s (${status})`);
            // Rebuild the channel after a short backoff. Guard against stacking timers.
            if (!reconnectTimer) {
              reconnectTimer = setTimeout(() => setRetryTick((t) => t + 1), 2000);
            }
          }
        }),
    ]);

    // When the network drops, the websocket dies silently and supabase-js does
    // not always re-establish it. Rebuild the channel on the `online` event so
    // caisse/cuisine resume live updates the moment connectivity returns -
    // without needing a page reload.
    const onOnline = () => {
      markMissed();
      setRetryTick((t) => t + 1);
    };
    window.addEventListener('online', onOnline);

    return () => {
      disposed = true;
      window.removeEventListener('online', onOnline);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      unsubscribe();
    };
  }, [channelName, table, filter, event, enabled, retryTick, channelUp, channelDown]);
}
