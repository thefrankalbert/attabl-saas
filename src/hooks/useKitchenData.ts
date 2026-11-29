'use client';

import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useSessionState } from '@/hooks/useSessionState';
import { Bell, Utensils, CheckCircle2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter, useParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useToast } from '@/components/ui/use-toast';
import { useSound } from '@/contexts/SoundContext';
import { usePrivateBroadcast } from '@/hooks/usePrivateBroadcast';
import { fetchKitchenOrders, kitchenActiveSince } from '@/lib/kitchen/fetch-kitchen-orders';
import { fetchRestaurantDayStart } from '@/lib/service-day';
import { useUpdateOrderStatus } from '@/hooks/mutations/useUpdateOrderStatus';
import { useFullscreen } from '@/hooks/useFullscreen';
import { logger } from '@/lib/logger';
import type { KitchenOrder, OrderStatus, ItemStatus, KDSZoneFilter } from '@/types/admin.types';
import { MOCK_ORDERS } from '@/hooks/kitchen-mock-data';
import { submitOrder } from '@/lib/offline/submit-order';

/**
 * OFF-12. Envoie un geste de cuisine par le dispositif outbox au lieu d'appeler
 * la Server Action en direct.
 *
 * Avant, l'ecran cuisine etait le seul poste a ne pas beneficier du hors ligne:
 * marquer 14 articles "prets" pendant une coupure, c'etait 14 erreurs rouges et
 * tout le travail perdu, alors que le meme geste au niveau COMMANDE etait deja
 * durable. Meme endpoint idempotent, meme cle rejouee a l'identique.
 *
 * `scopeKey` = la commande: les gestes d'une meme commande se rejouent DANS
 * L'ORDRE (OFF-08). Sans lui, un "tout pret" pourrait s'appliquer avant le
 * changement d'article qui le precede et l'ecran afficherait un etat incoherent.
 *
 * La forme de retour imite celle des Server Actions (`{ error }`) pour rester
 * un remplacement direct sur les appels existants. Une mise en file compte comme
 * un succes: l'action est durablement capturee, le bandeau de synchronisation
 * porte l'information de ce qui reste a envoyer.
 */
async function sendKitchenMutationNow(
  body: Record<string, unknown>,
  orderId: string,
): Promise<{ error?: string }> {
  const result = await submitOrder({
    endpoint: '/api/orders/mutations',
    body,
    clientRequestId: crypto.randomUUID(),
    scopeKey: `order:${orderId}`,
  });
  if (result.status === 'sent' || result.status === 'queued') return {};
  return { error: result.error };
}

// --- Types ----------------------------------------------

interface UseKitchenDataParams {
  tenantId: string;
  /** When true, zone filter UI is shown and queries adapt. When false, all items go to KDS. */
  barDisplayEnabled?: boolean;
  /** Active zone filter: 'all' shows everything, 'kitchen' shows kitchen+mixed, 'bar' shows bar+mixed */
  zoneFilter?: KDSZoneFilter;
}

interface ColumnConfig {
  dot: string;
  countBadge: string;
  colBg: string;
  emptyIcon: React.ComponentType<{ className?: string }>;
  label: string;
  emptyLabel: string;
}

type ColumnKey = 'pending' | 'preparing' | 'ready';

export interface UseKitchenDataReturn {
  // Data
  pendingOrders: KitchenOrder[];
  preparingOrders: KitchenOrder[];
  readyOrders: KitchenOrder[];
  allOrders: KitchenOrder[];
  columnOrders: Record<ColumnKey, KitchenOrder[]>;
  totalActive: number;
  completedToday: number;
  completedOrders: KitchenOrder[];
  columns: Record<ColumnKey, ColumnConfig>;
  loading: boolean;

  // State
  showMockData: boolean;
  setShowMockData: (v: boolean) => void;
  lastUpdate: Date;
  /**
   * true = l'ecran n'a pas reussi a se resynchroniser (OFF-04). `lastUpdate`
   * reste alors l'heure du dernier succes reel, pas celle du dernier essai.
   */
  stale: boolean;
  /**
   * true des le premier chargement reussi. Faux + `stale`: aucune commande n'a
   * jamais pu etre lue, la liste vide ne veut PAS dire "rien a preparer".
   */
  hasLoaded: boolean;
  isFullscreen: boolean;
  activeTab: ColumnKey;
  setActiveTab: (tab: ColumnKey) => void;

  // Zone
  zoneFilter: KDSZoneFilter;
  barDisplayEnabled: boolean;

  // Sound
  soundEnabled: boolean;
  toggleSound: () => void;
  audioRef: React.RefObject<HTMLAudioElement | null>;

  // Actions
  handleStatusChange: (orderId: string, newStatus: OrderStatus) => Promise<void>;
  updateItemStatus: (
    orderId: string,
    itemId: string,
    newStatus: ItemStatus,
    allItems: { id: string; item_status?: string }[],
  ) => Promise<void>;
  markAllItemsReady: (orderId: string, itemIds: string[]) => Promise<void>;
  setCourseHeld: (orderId: string, course: string, held: boolean) => Promise<void>;
  /** true tant qu'un geste attend sa reponse : pas de rechargement automatique. */
  isBusy: () => boolean;
  toggleFullscreen: () => void;
  loadOrders: () => Promise<void>;
  goBack: () => void;
}

// --- Column style config (no translatable text) ------------
const COLUMN_STYLES = {
  pending: {
    dot: 'bg-amber-400/60',
    countBadge: 'text-app-text-secondary bg-app-elevated',
    colBg: '',
    emptyIcon: Bell,
  },
  preparing: {
    dot: 'bg-blue-400/60',
    countBadge: 'text-app-text-secondary bg-app-elevated',
    colBg: '',
    emptyIcon: Utensils,
  },
  ready: {
    dot: 'bg-status-success/60',
    countBadge: 'text-app-text-secondary bg-app-elevated',
    colBg: '',
    emptyIcon: CheckCircle2,
  },
} as const;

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
    setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status: newStatus } : o)));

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

  // Fetch completed orders today (delivered/cancelled)
  const [completedOrders, setCompletedOrders] = useState<KitchenOrder[]>([]);
  const dayStartRef = useRef<{ value: Date | null; readAt: number }>({ value: null, readAt: 0 });
  const loadCompleted = useCallback(async () => {
    try {
      // "Terminees aujourd'hui" = la journee de SERVICE du restaurant, lue en
      // base (meme journee que la caisse et l'accueil). Sans reponse : les 24
      // dernieres heures, jamais minuit de la tablette.
      // Relue au plus toutes les 5 minutes : cette liste se recharge a chaque
      // rafraichissement des tickets (15 secondes).
      if (Date.now() - dayStartRef.current.readAt > 5 * 60 * 1000) {
        dayStartRef.current = {
          value: await fetchRestaurantDayStart(supabase, tenantId),
          readAt: Date.now(),
        };
      }
      const dayStart = dayStartRef.current.value;
      setCompletedOrders(
        await fetchKitchenOrders(supabase, {
          tenantId,
          statuses: ['delivered', 'cancelled'],
          since: dayStart ? dayStart.toISOString() : kitchenActiveSince(),
          ascending: false,
          barDisplayEnabled,
          zoneFilter,
        }),
      );
    } catch (error) {
      // Liste secondaire (historique du jour) : l'echec est journalise, l'ecran
      // garde la liste precedente.
      logger.error('KDS completed loading error', error);
    }
  }, [supabase, tenantId, barDisplayEnabled, zoneFilter]);

  // Reload completed when active orders change (an order just got delivered)
  useEffect(() => {
    loadCompleted();
  }, [loadCompleted, orders]);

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
