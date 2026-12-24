import type { Tenant, TenantAlert } from '@/types/command-center.types';
import { orderStatusClock } from '@/components/admin/dashboard/orders-table.constants';
import { isSubscriptionUsable } from '@/lib/plans/features';
import type { SubscriptionStatus } from '@/types/billing';
import { isLocked, type DerivableOrder } from './command-center.derive';

type ClockInput = Parameters<typeof orderStatusClock>[0];

const ACTIVE = ['pending', 'confirmed', 'preparing', 'ready'];
const MAX_CANCELLED = 4;

function lockAlert(t: Tenant): TenantAlert['kind'] | null {
  if (t.subscription_status === 'frozen') return 'frozen';
  if (t.subscription_status && !isSubscriptionUsable(t.subscription_status as SubscriptionStatus)) {
    return 'expired';
  }
  return isLocked(t) ? 'offline' : null;
}

/** Alertes, les retards d'abord (a traiter maintenant), puis acces coupes, annulations. */
export function buildAlerts(tenants: Tenant[], orders: DerivableOrder[], now: Date): TenantAlert[] {
  const locks: TenantAlert[] = [];
  const late: TenantAlert[] = [];
  for (const t of tenants) {
    const base = { tenantId: t.id, tenantName: t.name };
    const kind = lockAlert(t);
    if (kind) {
      locks.push({
        ...base,
        id: `${kind}-${t.id}`,
        kind,
        href: `/sites/${t.slug}/admin/subscription`,
      });
      continue;
    }
    const overdue = orders.filter(
      (o) =>
        o.tenant_id === t.id &&
        ACTIVE.includes(o.status ?? '') &&
        orderStatusClock(o as ClockInput, now.getTime()).tone !== 'muted',
    );
    if (overdue.length === 0) continue;
    const onlyPending = overdue.every((o) => o.status === 'pending');
    late.push({
      ...base,
      id: `late-${t.id}`,
      kind: 'late',
      count: overdue.length,
      href: `/sites/${t.slug}/admin/orders${onlyPending ? '?status=pending' : ''}`,
    });
  }

  const byId = new Map(tenants.map((t) => [t.id, t]));
  const cancelled: TenantAlert[] = orders
    .filter((o) => o.status === 'cancelled' && byId.has(o.tenant_id))
    .toSorted((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, MAX_CANCELLED)
    .map((o) => {
      const t = byId.get(o.tenant_id) as Tenant;
      return {
        id: o.id,
        kind: 'cancelled',
        tenantId: t.id,
        tenantName: t.name,
        orderNumber: o.order_number || o.id.slice(0, 6),
        createdAt: o.created_at,
        href: `/sites/${t.slug}/admin/orders/${o.id}`,
      };
    });

  return [
    ...late,
    ...locks.toSorted((a, b) => Number(a.kind === 'offline') - Number(b.kind === 'offline')),
    ...cancelled,
  ];
}
