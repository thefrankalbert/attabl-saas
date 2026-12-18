'use client';

import { useTranslations } from 'next-intl';
import type { Order } from '@/types/admin.types';
import { PAYMENT_META, STATUS_META, TONE, orderStatusClock } from './orders-table.constants';

/**
 * Display values shared by the desktop row and the phone card of the
 * dashboard orders list, so both always show the same thing.
 * nowMs is null until hydrated: time of day and age are browser-only.
 */
export function useOrderRowView(o: Order, locale: string, nowMs: number | null) {
  const t = useTranslations('admin');
  const to = useTranslations('orders');

  const meta = STATUS_META[o.status] ?? STATUS_META.pending;
  const created = new Date(o.created_at);
  const clock = nowMs === null ? null : orderStatusClock(o, nowMs);
  // Duree lisible: "moins d'une minute", "12 min", "2 h", "2 h 5 min".
  const duration = (minutes: number) =>
    minutes < 60
      ? t('durationMin', { n: minutes })
      : minutes % 60 === 0
        ? t('durationHour', { h: Math.floor(minutes / 60) })
        : t('durationHourMin', { h: Math.floor(minutes / 60), m: minutes % 60 });
  // Au-dela de 24 h une duree ne se lit plus: on affiche la date.
  const since =
    clock && nowMs !== null && clock.minutes >= 1440
      ? new Date(nowMs - clock.minutes * 60_000).toLocaleDateString(locale, {
          day: 'numeric',
          month: 'short',
        })
      : null;
  const emporter = o.service_type === 'takeaway' || o.service_type === 'delivery';
  const pay = o.payment_status ? PAYMENT_META[o.payment_status] : null;

  return {
    meta,
    statusLabel: to(meta.labelKey),
    // Long numbers (CMD-20260403-001) shortened for display: #001
    shortNumber: o.order_number ? `#${o.order_number.split('-').pop()}` : o.id.slice(0, 8),
    itemNames: (o.items ?? []).map((it) => it.name).join(', ') || '-',
    channel: o.service_type ? (emporter ? t('channelEmporter') : t('channelSurplace')) : null,
    timeLabel:
      nowMs === null
        ? '--:--'
        : created.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
    // Une seule pastille de duree par ligne (elle remplace l'ancien "il y a X"):
    // depuis quand la commande est dans son etat, coloree quand elle tarde.
    rel:
      clock === null
        ? '-'
        : since !== null
          ? since
          : clock.kind === 'pending'
            ? t('orderClockPending', { duration: duration(clock.minutes) })
            : clock.kind === 'placed'
              ? t('orderClockPlaced', { duration: duration(clock.minutes) })
              : clock.kind === 'ready'
                ? t('orderClockReady', { duration: duration(clock.minutes) })
                : clock.minutes < 60
                  ? t('agoMin', { n: clock.minutes })
                  : t('agoHour', { n: Math.floor(clock.minutes / 60) }),
    tone: TONE[clock?.tone ?? 'muted'],
    pay,
    payLabel: pay ? t(pay.labelKey) : null,
  };
}
