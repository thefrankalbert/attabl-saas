import type { IconSvgElement } from '@hugeicons/react';
import {
  CheckmarkCircle02Icon,
  Notification01Icon,
  Restaurant01Icon,
} from '@hugeicons/core-free-icons';
import type { KitchenOrder, OrderStatus, ItemStatus, KDSZoneFilter } from '@/types/admin.types';

// --- Types ----------------------------------------------

export interface UseKitchenDataParams {
  tenantId: string;
  /** When true, zone filter UI is shown and queries adapt. When false, all items go to KDS. */
  barDisplayEnabled?: boolean;
  /** Active zone filter: 'all' shows everything, 'kitchen' shows kitchen+mixed, 'bar' shows bar+mixed */
  zoneFilter?: KDSZoneFilter;
}

export interface ColumnConfig {
  dot: string;
  countBadge: string;
  colBg: string;
  emptyIcon: IconSvgElement;
  label: string;
  emptyLabel: string;
}

export type ColumnKey = 'pending' | 'preparing' | 'ready';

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
export const COLUMN_STYLES = {
  pending: {
    dot: 'bg-amber-400/60',
    countBadge: 'text-app-text-secondary bg-app-elevated',
    colBg: '',
    emptyIcon: Notification01Icon,
  },
  preparing: {
    dot: 'bg-blue-400/60',
    countBadge: 'text-app-text-secondary bg-app-elevated',
    colBg: '',
    emptyIcon: Restaurant01Icon,
  },
  ready: {
    dot: 'bg-status-success/60',
    countBadge: 'text-app-text-secondary bg-app-elevated',
    colBg: '',
    emptyIcon: CheckmarkCircle02Icon,
  },
} as const;
