'use client';

import { useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { subscribeWithAuth } from '@/lib/supabase/realtime-auth';
import { useOutageWarning } from '@/hooks/useOutageWarning';

interface UsePrivateBroadcastOptions {
  /** Sujet du canal, par exemple `kitchen:<tenant_id>`. */
  topic: string;
  /** Nom de l'evenement diffuse par la base (`realtime.send`). */
  event: string;
  onMessage: (payload: Record<string, unknown>) => void;
  enabled?: boolean;
}

/**
 * Ecoute un canal de DIFFUSION PRIVE (lot 2 des roles). L'autorisation est
 * jugee par la base (politique sur `realtime.messages`) avec le jeton du
 * membre : le canal n'est rejoint qu'apres `realtime.setAuth()`
 * (`subscribeWithAuth`). Un membre sans le droit recoit CHANNEL_ERROR ; l'ecran
 * garde alors son rechargement periodique comme filet.
 */
export function usePrivateBroadcast({
  topic,
  event,
  onMessage,
  enabled = true,
}: UsePrivateBroadcastOptions): void {
  const callbackRef = useRef(onMessage);
  useEffect(() => {
    callbackRef.current = onMessage;
  });

  // Incremente pour reconstruire le canal (erreur, retour du reseau).
  const [retryTick, setRetryTick] = useState(0);

  const { up: channelUp, down: channelDown } = useOutageWarning(`${topic}|${event}|${enabled}`);

  useEffect(() => {
    if (!enabled) return;

    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    const supabase = createClient();

    const unsubscribe = subscribeWithAuth(supabase, topic, () => [
      supabase
        .channel(topic, { config: { private: true } })
        .on('broadcast', { event }, (message) => {
          callbackRef.current((message.payload ?? {}) as Record<string, unknown>);
        })
        .subscribe((status) => {
          if (disposed) return;
          if (status === 'SUBSCRIBED') channelUp();
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            channelDown(`Private channel ${topic} still down after 60 s (${status})`);
            if (!reconnectTimer) {
              // Plus lent que les abonnements de table : un refus de droit ne
              // se repare pas en reessayant vite.
              reconnectTimer = setTimeout(() => setRetryTick((t) => t + 1), 10_000);
            }
          }
        }),
    ]);

    const onOnline = () => setRetryTick((t) => t + 1);
    window.addEventListener('online', onOnline);

    return () => {
      disposed = true;
      window.removeEventListener('online', onOnline);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      unsubscribe();
    };
  }, [topic, event, enabled, retryTick, channelUp, channelDown]);
}
