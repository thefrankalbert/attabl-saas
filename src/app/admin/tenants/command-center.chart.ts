import type { ChartClock, ChartDataPoint, ChartPeriod } from '@/types/command-center.types';
import { isoToZonedDay } from '@/lib/timezones';
import {
  paymentMajorAmount,
  serviceClock,
  windowStart,
  type DerivablePayment,
} from './command-center.derive';

export const CHART_DAYS: Record<ChartPeriod, number> = { '90d': 90, '30d': 30, '7d': 7 };

const DAY_MS = 24 * 60 * 60 * 1000;
/** Les deux types emportes; sur place et service en chambre font l'autre serie. */
const TAKEAWAY = ['takeaway', 'delivery'];

export function chartStart(tenants: ChartClock[], period: ChartPeriod, now: Date): Date {
  return windowStart(tenants, CHART_DAYS[period] - 1, now);
}

/** Un point par jour de service (du restaurant), Sur place et A emporter. */
export function bucketChart(
  payments: DerivablePayment[],
  tenants: ChartClock[],
  period: ChartPeriod,
  now: Date,
): ChartDataPoint[] {
  const clocks = new Map(tenants.map((t) => [t.id, serviceClock(t)]));
  const dayOf = (tenantId: string, at: number): string | null => {
    const clock = clocks.get(tenantId);
    return clock ? isoToZonedDay(new Date(at - clock.offsetMs).toISOString(), clock.tz) : null;
  };
  const last = tenants
    .map((t) => dayOf(t.id, now.getTime()) as string)
    .toSorted()
    .at(-1);
  if (!last) return [];

  const days = new Map<string, ChartDataPoint>();
  for (let i = CHART_DAYS[period] - 1; i >= 0; i--) {
    const date = new Date(Date.parse(last) - i * DAY_MS).toISOString().slice(0, 10);
    days.set(date, { date, surplace: 0, emporter: 0 });
  }
  for (const p of payments) {
    const point = days.get(dayOf(p.tenant_id, Date.parse(p.created_at)) ?? '');
    if (!point) continue;
    point[TAKEAWAY.includes(p.service_type ?? '') ? 'emporter' : 'surplace'] +=
      paymentMajorAmount(p);
  }
  return [...days.values()];
}
