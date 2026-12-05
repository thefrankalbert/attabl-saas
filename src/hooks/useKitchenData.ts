'use client';

import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useSessionState } from '@/hooks/useSessionState';
import { useTranslations } from 'next-intl';
import { useRouter, useParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useToast } from '@/components/ui/use-toast';
import { useSound } from '@/contexts/SoundContext';
import { usePrivateBroadcast } from '@/hooks/usePrivateBroadcast';
import { fetchKitchenOrders, kitchenActiveSince } from '@/lib/kitchen/fetch-kitchen-orders';
import { useKitchenCompleted } from '@/hooks/useKitchenCompleted';
import { sendKitchenMutationNow } from '@/hooks/kitchen-mutation';
import {
  COLUMN_STYLES,
  type ColumnConfig,
  type ColumnKey,
  type UseKitchenDataParams,
  type UseKitchenDataReturn,
} from '@/hooks/useKitchenData.types';
import { useUpdateOrderStatus } from '@/hooks/mutations/useUpdateOrderStatus';
import { useFullscreen } from '@/hooks/useFullscreen';
import { logger } from '@/lib/logger';
import type { KitchenOrder, OrderStatus, ItemStatus } from '@/types/admin.types';
import { MOCK_ORDERS } from '@/hooks/kitchen-mock-data';

// --- Hook -----------------------------------------------

export function useKitchenData({
  tenantId,
  barDisplayEnabled = false,
  zoneFilter = 'all',
}: UseKitchenDataParams): UseKitchenDataReturn {
  const t = useTranslations('kitchen');
  const tc = useTranslations('common');
  const ta = useTranslations('admin');

  const [orders, setOrders] = useState<KitchenOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [showMockData, setShowMockData] = useState(false);
  const [lastUpdate, setLastUpdate] = useState<Date>(new Date());
  const [stale, setStale] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const { isFullscreen, toggleFullscreen } = useFullscreen();
  const [activeTab, setActiveTab] = useSessionState<ColumnKey>('kitchen:activeTab', 'pending');

  const { soundEnabled, toggleSound, play: playNotification, audioRef } = useSound();

  const { toast } = useToast();
  const router = useRouter();
  const [supabase] = useState(() => createClient());
  // Outbox-backed order-status mutation (durable offline replay).
  const updateOrderStatusMutation = useUpdateOrderStatus(tenantId);

  // --- Columns with translated labels ---------------------
  const columns: Record<ColumnKey, ColumnConfig> = {
    pending: {
      ...COLUMN_STYLES.pending,
      label: t('columnPending'),
      emptyLabel: t('emptyPending'),
    },
    preparing: {
      ...COLUMN_STYLES.preparing,
      label: t('columnPreparing'),
      emptyLabel: t('emptyPreparing'),
    },
    ready: {
      ...COLUMN_STYLES.ready,
      label: t('columnReady'),
      emptyLabel: t('emptyReady'),
    },
  };

  // --- Data fetching --------------------------------------
  const loadOrders = useCallback(async () => {
    try {
      // Lot 2 : les vues de cuisine, jamais la table `orders` (ni montant ni
      // `orders.id`). Voir fetch-kitchen-orders.ts. Tickets ACTIFS : 24 heures
      // glissantes, jamais minuit de la tablette (un ticket de 23:50
      // disparaissait a 00:00 dans un bar ouvert la nuit).
      const mapped = await fetchKitchenOrders(supabase, {
        tenantId,
        statuses: ['pending', 'preparing', 'ready'],
        since: kitchenActiveSince(),
        ascending: true,
        barDisplayEnabled,
        zoneFilter,
      });

      setOrders(mapped);
      setLastUpdate(new Date());
      setStale(false);
      setHasLoaded(true);
    } catch (error) {
      logger.error('KDS loading error', error);
      // OFF-04. NE PAS toucher a lastUpdate ici. Auparavant le chargement ne
      // pouvait pas echouer hors ligne: la requete PostgREST etait servie depuis
      // le cache du service worker, renvoyait un 200 avec une liste vieille de
      // jusqu'a une heure, et le code marquait quand meme "derniere mise a jour:
      // maintenant". Le chef voyait un ecran vivant et en deduisait qu'aucune
      // nouvelle commande n'arrivait, alors que l'ecran etait fige.
      // Depuis OFF-02 ces lectures sont NetworkOnly, donc ce catch est vraiment
      // atteint hors ligne: on marque l'ecran comme non synchronise et on laisse
      // lastUpdate a l'heure du dernier succes REEL.
      setStale(true);
    } finally {
      setLoading(false);
    }
  }, [supabase, tenantId, barDisplayEnabled, zoneFilter]);

  // --- Initial load + polling fallback --------------------
  useEffect(() => {
    loadOrders();
    const interval = setInterval(loadOrders, 15000); // Polling fallback every 15s (realtime handles most updates)
    return () => clearInterval(interval);
  }, [loadOrders]);

  // --- Play sound when polling detects new orders --------
  const prevOrderCountRef = useRef(orders.length);

  useEffect(() => {
    if (orders.length > prevOrderCountRef.current) {
      playNotification();
    }
    prevOrderCountRef.current = orders.length;
  }, [orders.length, playNotification]);

  // --- Temps reel : canal de diffusion PRIVE de la cuisine --
  // La base diffuse sur `kitchen:<restaurant>` un message sans montant ni
  // `orders.id` a chaque changement de commande ou de ligne. Il ne sert qu'a
  // dire "recharge" : les rafales (une commande de 8 lignes = 9 messages) sont
  // regroupees en UN rechargement, 300 ms apres le dernier message. Le
  // rechargement periodique ci-dessus reste le filet si le canal tombe.
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleReload = useCallback(() => {
    if (reloadTimer.current) clearTimeout(reloadTimer.current);
    reloadTimer.current = setTimeout(() => {
      reloadTimer.current = null;
      void loadOrders();
    }, 300);
  }, [loadOrders]);

  useEffect(
    () => () => {
      if (reloadTimer.current) clearTimeout(reloadTimer.current);
    },
    [],
  );

  usePrivateBroadcast({
    topic: `kitchen:${tenantId}`,
    event: 'change',
    onMessage: scheduleReload,
    enabled: !!tenantId,
  });

  // --- Gestes en cours (rechargement automatique de version) --
  // Compte les gestes dont la reponse n'est pas revenue : l'ecran ne se
  // recharge jamais seul au milieu de l'un d'eux (voir useKitchenAutoReload).
  const gesturesInFlight = useRef(0);
  const isBusy = useCallback(() => gesturesInFlight.current > 0, []);
  const tracked = async <T>(gesture: () => Promise<T>): Promise<T> => {
    gesturesInFlight.current += 1;
    try {
      return await gesture();
    } finally {
      gesturesInFlight.current -= 1;
    }
  };

  // --- Status mutation ------------------------------------
  const handleStatusChange = async (orderId: string, newStatus: OrderStatus) => {
    // Passage a pret: on pose l'heure locale de `ready_at` pour que la pastille
    // "Prete depuis" apparaisse sans attendre le rafraichissement.
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              status: newStatus,
              ...(newStatus === 'ready' ? { ready_at: new Date().toISOString() } : {}),
            }
          : o,
      ),
    );

    try {
      // Outbox-backed: during an outage the flip is durably queued and replayed
      // idempotently on reconnect instead of failing hard in the kitchen.
      const result = await tracked(() =>
        updateOrderStatusMutation.mutateAsync({ orderId, status: newStatus }),
      );
      toast({
        title: result.queued
          ? ta('statusQueued')
          : newStatus === 'ready'
            ? t('actionAllReady')
            : ta('statusUpdated'),
      });
      loadOrders();
    } catch {
      // useUpdateOrderStatus already toasts the rejection; just resync the list
      // (drops the optimistic flip).
      loadOrders();
    }
  };

  const sendKitchenMutation = (body: Record<string, unknown>, orderId: string) =>
    tracked(() => sendKitchenMutationNow(body, orderId));

  // --- Item-level mutations ------------------------------
  const updateItemStatus = async (
    orderId: string,
    itemId: string,
    newStatus: ItemStatus,
    allItems: { id: string; item_status?: string }[],
  ) => {
    try {
      const result = await sendKitchenMutation(
        { type: 'item_status', orderId, itemIds: [itemId], status: newStatus },
        orderId,
      );
      if (result.error) {
        toast({ title: tc('error'), variant: 'destructive' });
        return;
      }

      const allReady = allItems.every((i) =>
        i.id === itemId ? newStatus === 'ready' : i.item_status === 'ready',
      );

      if (allReady && allItems.length > 0) {
        const result = await sendKitchenMutation(
          { type: 'status', orderId, status: 'ready' },
          orderId,
        );
        if (result.error) {
          toast({ title: tc('error'), variant: 'destructive' });
          loadOrders();
          return;
        }
        toast({ title: t('actionAllReady') });
      }

      loadOrders();
    } catch {
      toast({ title: tc('error'), variant: 'destructive' });
      loadOrders();
    }
  };

  const markAllItemsReady = async (orderId: string, itemIds: string[]) => {
    try {
      if (itemIds.length > 0) {
        const result = await sendKitchenMutation(
          { type: 'item_status', orderId, itemIds, status: 'ready' },
          orderId,
        );
        if (result.error) {
          toast({ title: tc('error'), variant: 'destructive' });
          return;
        }
      }

      const result = await sendKitchenMutation(
        { type: 'status', orderId, status: 'ready' },
        orderId,
      );

      if (result.error) {
        toast({ title: tc('error'), variant: 'destructive' });
        return;
      }

      toast({ title: t('orderMarkedReady') });
      loadOrders();
    } catch {
      toast({ title: tc('error'), variant: 'destructive' });
      loadOrders();
    }
  };

  // --- Fire/hold a course (KDS coursing) ------------------
  const setCourseHeld = async (orderId: string, course: string, held: boolean) => {
    try {
      const result = await sendKitchenMutation(
        { type: 'course_held', orderId, course, held },
        orderId,
      );
      if (result.error) {
        toast({ title: tc('error'), variant: 'destructive' });
      }
      loadOrders();
    } catch {
      toast({ title: tc('error'), variant: 'destructive' });
      loadOrders();
    }
  };

  // --- Fullscreen (shared hook) ---------------------------

  // --- Derived data ---------------------------------------
  // Only show mock data when user explicitly toggles Demo mode
  const displayOrders = useMemo(() => {
    return showMockData ? MOCK_ORDERS : orders;
  }, [orders, showMockData]);

  const pendingOrders = displayOrders.filter((o) => o.status === 'pending');
  const preparingOrders = displayOrders.filter((o) => o.status === 'preparing');
  const readyOrders = displayOrders.filter((o) => o.status === 'ready');

  const allOrders = useMemo(
    () =>
      [...pendingOrders, ...preparingOrders, ...readyOrders].sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
      ),
    [pendingOrders, preparingOrders, readyOrders],
  );

  const columnOrders: Record<ColumnKey, KitchenOrder[]> = {
    pending: pendingOrders,
    preparing: preparingOrders,
    ready: readyOrders,
  };

  const totalActive = pendingOrders.length + preparingOrders.length + readyOrders.length;

  // Terminees de la journee de service (voir useKitchenCompleted).
  const completedOrders = useKitchenCompleted({
    supabase,
    tenantId,
    barDisplayEnabled,
    zoneFilter,
    reloadKey: orders,
  });
  const completedToday = completedOrders.length;

  const params = useParams();
  const goBack = () => {
    // If in fullscreen, just exit fullscreen (stay on page)
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
      return;
    }
    // Otherwise navigate back to dashboard
    const site = params?.site as string | undefined;
    router.push(site ? `/sites/${site}/admin` : '/');
  };

  return {
    // Data
    pendingOrders,
    preparingOrders,
    readyOrders,
    allOrders,
    columnOrders,
    totalActive,
    completedToday,
    completedOrders,
    columns,
    loading,

    // State
    showMockData,
    setShowMockData,
    lastUpdate,
    stale,
    hasLoaded,
    isFullscreen,
    activeTab,
    setActiveTab,

    // Zone
    zoneFilter,
    barDisplayEnabled,

    // Sound
    soundEnabled,
    toggleSound,
    audioRef,

    // Actions
    handleStatusChange,
    updateItemStatus,
    markAllItemsReady,
    setCourseHeld,
    isBusy,
    toggleFullscreen,
    loadOrders,
    goBack,
  };
}
