import {
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  Loading03Icon,
} from '@hugeicons/core-free-icons';
import type { IconSvgElement } from '@hugeicons/react';
import { DEFAULT_REMINDER_SETTINGS } from '@/lib/validations/reminders.schema';
import type { Order, OrderStatus, PaymentStatus } from '@/types/admin.types';

export const PAGE_SIZE = 10;
export const PAGE_SIZE_OPTIONS = [10, 20, 50];

// Override the shadcn Table defaults (uppercase 12px th / 14px td) to match the
// maquette: normal-case 13px/500 muted headers, 13px cells with 10px padding.
export const HEAD_CLS =
  'h-10 px-2 text-[13px] font-medium normal-case tracking-normal whitespace-nowrap text-[var(--muted-foreground)]';
export const CELL_CLS = 'px-2 py-2.5 text-[13px] whitespace-nowrap';

// A checked column always shows, except in the md to lg table (card about
// 640px): there the columns AND their "Columns" checkboxes are hidden together.
export const OPTIONAL_COL_CLS = 'md:max-lg:hidden';
// Type also waits for 1100px: next to the one-line clock pill it overflows before.
export const TYPE_COL_CLS = 'md:max-[1100px]:hidden';

// The order column absorbs the leftover width: its item names truncate.
export const ORDER_COL_CLS = 'w-full max-w-0 min-w-20';

// Elapsed-time pill tones (maquette u-gray / u-orange / u-red)
export const TONE = {
  muted: { bg: 'var(--muted)', fg: 'var(--muted-foreground)' },
  warn: { bg: 'color-mix(in oklab, var(--warning) 18%, transparent)', fg: 'var(--warning)' },
  urgent: {
    bg: 'color-mix(in oklab, var(--destructive) 18%, transparent)',
    fg: 'var(--destructive)',
  },
};

export type TabKey = 'all' | 'pending' | 'kitchen' | 'served' | 'cancelled';

export const TAB_FILTER: Record<TabKey, (s: OrderStatus) => boolean> = {
  all: () => true,
  pending: (s) => s === 'pending',
  kitchen: (s) => s === 'preparing' || s === 'ready',
  served: (s) => s === 'delivered',
  cancelled: (s) => s === 'cancelled',
};

export const STATUS_META: Record<
  OrderStatus,
  { icon: IconSvgElement; className: string; spin?: boolean; labelKey: string }
> = {
  pending: {
    icon: Clock01Icon,
    className: 'text-[var(--muted-foreground)]',
    labelKey: 'statusPendingCard',
  },
  preparing: {
    icon: Loading03Icon,
    className: 'text-[var(--warning)]',
    spin: true,
    labelKey: 'statusPreparingCard',
  },
  ready: {
    icon: CheckmarkCircle02Icon,
    className: 'text-[var(--success)]',
    labelKey: 'statusReadyCard',
  },
  delivered: {
    icon: CheckmarkCircle02Icon,
    className: 'text-[var(--success)]',
    labelKey: 'statusDeliveredCard',
  },
  cancelled: {
    icon: CancelCircleIcon,
    className: 'text-[var(--destructive)]',
    labelKey: 'statusCancelledCard',
  },
};

export const PAYMENT_META: Record<PaymentStatus, { labelKey: string; color: string }> = {
  paid: { labelKey: 'payPaid', color: 'text-[var(--success)]' },
  pending: { labelKey: 'payPending', color: 'text-[var(--warning)]' },
  partial: { labelKey: 'payPartial', color: 'text-[var(--warning)]' },
  refunded: { labelKey: 'payRefunded', color: 'text-[var(--muted-foreground)]' },
  comp: { labelKey: 'payComped', color: 'text-status-info' },
};

export type ColKey = 'type' | 'payment' | 'items';

export const NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  pending: 'preparing',
  preparing: 'ready',
  ready: 'delivered',
};

type OrderClockKind = 'pending' | 'placed' | 'ready' | 'ago';

export interface OrderClock {
  kind: OrderClockKind;
  /** Minutes entieres ecoulees depuis le point de depart de l'horloge. */
  minutes: number;
  tone: keyof typeof TONE;
}

/**
 * Delai de retard des deux attentes que les rappels connaissent (reglage par
 * defaut des rappels; le reglage propre a chaque restaurant n'est pas lu ici).
 * "Tres en retard" (rouge) = le double.
 */
const PENDING_LATE_MIN = DEFAULT_REMINDER_SETTINGS.not_started_min;
const READY_LATE_MIN = DEFAULT_REMINDER_SETTINGS.ready_not_served_min;
/** Commande passee mais pas servie: seuils deja utilises par la liste (orange, puis rouge). */
const PLACED_WARN_MIN = 15;
const PLACED_URGENT_MIN = 30;

const toneFor = (minutes: number, warnAt: number, urgentAt: number): keyof typeof TONE =>
  minutes >= urgentAt ? 'urgent' : minutes >= warnAt ? 'warn' : 'muted';

const minutesSince = (iso: string, nowMs: number) =>
  Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / 60000));

/**
 * La pastille de duree d'une commande: depuis quand elle est dans son etat.
 *  - en attente: depuis la commande, en retard des 5 min (defaut des rappels);
 *  - en preparation: "commandee il y a" (la base ne date pas le passage en
 *    preparation, seulement la commande), seuils 15 / 30 min;
 *  - prete: depuis `ready_at` (pose par un declencheur), en retard des 3 min;
 *  - servie, annulee: l'age de la commande, sans couleur.
 * Pure: `nowMs` vient de l'horloge de la page.
 */
export function orderStatusClock(
  order: Pick<Order, 'status' | 'created_at' | 'ready_at'>,
  nowMs: number,
): OrderClock {
  // Statuts historiques encore presents en base: confirmed se comporte comme
  // pending, served comme delivered.
  const status: string =
    order.status === ('confirmed' as string)
      ? 'pending'
      : order.status === ('served' as string)
        ? 'delivered'
        : order.status;
  switch (status) {
    case 'pending': {
      const minutes = minutesSince(order.created_at, nowMs);
      return {
        kind: 'pending',
        minutes,
        tone: toneFor(minutes, PENDING_LATE_MIN, PENDING_LATE_MIN * 2),
      };
    }
    case 'preparing': {
      const minutes = minutesSince(order.created_at, nowMs);
      return {
        kind: 'placed',
        minutes,
        tone: toneFor(minutes, PLACED_WARN_MIN, PLACED_URGENT_MIN),
      };
    }
    case 'ready': {
      // Sans ready_at (ligne anterieure au declencheur), l'instant de preparation
      // est inconnu: on dit "commandee il y a" avec les seuils de la commande.
      if (!order.ready_at) {
        const minutes = minutesSince(order.created_at, nowMs);
        return {
          kind: 'placed',
          minutes,
          tone: toneFor(minutes, PLACED_WARN_MIN, PLACED_URGENT_MIN),
        };
      }
      const minutes = minutesSince(order.ready_at, nowMs);
      return {
        kind: 'ready',
        minutes,
        tone: toneFor(minutes, READY_LATE_MIN, READY_LATE_MIN * 2),
      };
    }
    default:
      return { kind: 'ago', minutes: minutesSince(order.created_at, nowMs), tone: 'muted' };
  }
}
