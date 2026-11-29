import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '@/lib/logger';
import { resolveTenantTimezone } from '@/lib/timezones';
import {
  parseReminderSettings,
  type ReminderRule,
  type ReminderSettings,
} from '@/lib/validations/reminders.schema';
import type { OpeningHoursMap } from '@/types/admin.types';
import { loadPosteOverrides } from '@/lib/auth/member-rights';
import { toPermissionMap, toPostes } from '@/lib/permissions';
import { STAFF_POSTES } from '@/types/permission.types';
import type { ServicePush } from '@/services/push.service';
import {
  dueNotStarted,
  dueReadyNotServed,
  managersOf,
  moneyReadersOf,
  preServiceWindow,
  weeklyCoachWindow,
  type DueReminder,
  type ReadyOrder,
  type StaffMember,
  type WaitingOrder,
} from './rules';
import {
  coachMessage,
  formatRef,
  localeOf,
  preServiceMessage,
  serviceMessage,
  type ReminderMessage,
} from './messages';
import { loadCoachFacts, loadStockFacts } from './reminder-facts';
import { createReminderDelivery, type ReminderGroup } from './reminder-delivery';
import {
  MINUTE,
  SERVICE_RULES,
  STALE_AFTER_MIN,
  createReminderResolution,
  inBatches,
} from './reminder-resolution';

/** Au-dela, ce n'est plus un probleme de service en cours mais de l'historique. */
const LIVE_WINDOW_MIN = 180;
interface TenantRow {
  id: string;
  slug: string;
  country: string | null;
  opening_hours: OpeningHoursMap | null;
  default_locale: string | null;
}

export interface TickReport {
  tenants: number;
  sent: number;
  resolved: number;
}

/**
 * Moteur de rappels. Appele chaque minute par /api/cron/reminders avec le
 * client service_role (il lit tous les restaurants: operation de plateforme).
 * Ne leve jamais: une panne d'un restaurant ne bloque pas les autres.
 */
export function createReminderService(supabase: SupabaseClient, deps: { push: ServicePush }) {
  const { recipientsAlreadySent, sendGroup } = createReminderDelivery(supabase, deps.push);
  const { resolveSettled } = createReminderResolution(supabase);

  async function loadContext() {
    const { data: tenants, error } = await supabase
      .from('tenants')
      .select('id, slug, country, opening_hours, default_locale')
      .eq('is_active', true)
      .is('deleted_at', null)
      .is('suspended_at', null)
      // Le restaurant prive de la plateforme heberge l'administration, pas un service.
      .neq('slug', '__platform');
    if (error) throw error;
    const rows = (tenants ?? []) as TenantRow[];
    const ids = rows.map((t) => t.id);
    if (ids.length === 0) return null;

    // B88: la liste des restaurants est decoupee par lots (URL GET bornee),
    // comme les autres listes de ce fichier: au-dela d'un certain nombre de
    // restaurants, plus aucun rappel ne partait.
    const [settingsRows, staffRows, muteRows] = await Promise.all([
      inBatches(ids, async (batch) => {
        const { data, error: e } = await supabase
          .from('reminder_settings')
          .select('tenant_id, config')
          .in('tenant_id', batch);
        if (e) throw e;
        return data ?? [];
      }),
      inBatches(ids, async (batch) => {
        const { data, error: e } = await supabase
          .from('admin_users')
          .select('id, user_id, tenant_id, postes, permission_overrides')
          .in('tenant_id', batch)
          .eq('is_active', true)
          .is('deleted_at', null);
        if (e) throw e;
        return data ?? [];
      }),
      inBatches(ids, async (batch) => {
        const { data, error: e } = await supabase
          .from('reminder_preferences')
          .select('admin_user_id, rule')
          .in('tenant_id', batch)
          .eq('muted', true);
        if (e) throw e;
        return data ?? [];
      }),
    ]);

    const settings = new Map<string, ReminderSettings>(
      settingsRows.map((r) => [r.tenant_id as string, parseReminderSettings(r.config)]),
    );
    const staff: StaffMember[] = staffRows.map((s) => ({
      id: s.id as string,
      userId: (s.user_id as string | null) ?? null,
      tenantId: s.tenant_id as string,
      postes: toPostes(s.postes),
      overrides: toPermissionMap(s.permission_overrides),
    }));
    const muted = new Set(muteRows.map((m) => `${m.admin_user_id}:${m.rule}`));
    return {
      tenants: new Map(rows.map((t) => [t.id, t])),
      ids,
      settingsOf: (id: string) => settings.get(id) ?? parseReminderSettings(null),
      staff,
      muted,
    };
  }

  function groupService(
    dues: DueReminder[],
    ctx: NonNullable<Awaited<ReturnType<typeof loadContext>>>,
  ): ReminderGroup[] {
    const groups = new Map<string, ReminderGroup>();
    for (const d of dues) {
      if (ctx.muted.has(`${d.recipientId}:${d.rule}`)) continue;
      const tenant = ctx.tenants.get(d.tenantId);
      const recipient = ctx.staff.find((s) => s.id === d.recipientId);
      if (!tenant || !recipient) continue;
      const key = `${d.recipientId}:${d.rule}:${d.level}`;
      const settings = ctx.settingsOf(d.tenantId);
      const delay =
        d.rule === 'order_ready_not_served'
          ? settings.ready_not_served_min
          : settings.not_started_min;
      const rule = d.rule as (typeof SERVICE_RULES)[number];
      const level = d.level;
      const locale = localeOf(tenant.default_locale);
      const g = groups.get(key) ?? {
        tenant,
        recipient,
        rule: d.rule,
        level,
        subjects: [],
        message: (labels: string[]) => serviceMessage(rule, level, labels, delay, locale),
      };
      g.subjects.push({ key: d.subjectKey, label: formatRef(d.ref) });
      groups.set(key, g);
    }
    return [...groups.values()];
  }

  return {
    async tick(now: Date): Promise<TickReport> {
      const report: TickReport = { tenants: 0, sent: 0, resolved: 0 };
      try {
        const ctx = await loadContext();
        if (!ctx) return report;
        report.tenants = ctx.ids.length;
        // Cles ecrites par l'ancien code (sur `orders.id`) : reprises sur
        // `kitchen_id` AVANT de chercher les rappels ouverts. Sans cela ils
        // etaient introuvables, donc soldes et leurs notifications retirees de
        // la cloche alors que les commandes attendaient encore : une alerte
        // PERDUE par rappel ouvert a la mise en ligne (mesure du banc). Apres
        // L2-B plus aucune cle n'est ecrite sur `orders.id` : l'appel reste, il
        // ne touche alors aucune ligne (une mise a jour bornee a 6 heures). A
        // part : une panne ici ne doit empecher ni le menage ni les rappels.
        try {
          const { error } = await supabase.rpc('reprendre_cles_rappels', {
            p_depuis: new Date(now.getTime() - STALE_AFTER_MIN * MINUTE).toISOString(),
          });
          if (error) throw error;
        } catch (err) {
          logger.error('Reminders: key migration failed', err);
        }
        // A part: une panne du menage ne doit pas empecher les nouveaux rappels.
        try {
          report.resolved = await resolveSettled(ctx.ids, now);
        } catch (err) {
          logger.error('Reminders: resolution failed', err);
        }

        const live = new Date(now.getTime() - LIVE_WINDOW_MIN * MINUTE).toISOString();
        // B88: par lots de restaurants, comme le reste du fichier.
        const [readyRows, waitingRows, assignRows] = await Promise.all([
          inBatches(ctx.ids, async (batch) => {
            const { data, error } = await supabase
              .from('orders')
              .select(
                'kitchen_id, tenant_id, ready_at, server_id, table_id, table_number, order_number',
              )
              .in('tenant_id', batch)
              .eq('status', 'ready')
              .gte('ready_at', live);
            if (error) throw error;
            return data ?? [];
          }),
          inBatches(ctx.ids, async (batch) => {
            const { data, error } = await supabase
              .from('orders')
              .select('kitchen_id, tenant_id, created_at, table_number, order_number')
              .in('tenant_id', batch)
              .in('status', ['pending', 'confirmed'])
              .gte('created_at', live);
            if (error) throw error;
            return data ?? [];
          }),
          inBatches(ctx.ids, async (batch) => {
            const { data, error } = await supabase
              .from('table_assignments')
              .select('table_id, server_id, started_at')
              .in('tenant_id', batch)
              .is('ended_at', null)
              .order('started_at', { ascending: true });
            if (error) throw error;
            return data ?? [];
          }),
        ]);

        // Le plus recent gagne (ordre croissant: la derniere ecriture reste).
        // Une table n'appartient qu'a un restaurant, donc a un seul lot.
        const assigned = new Map<string, string>();
        for (const a of assignRows) assigned.set(a.table_id as string, a.server_id as string);

        const dues = [
          ...dueReadyNotServed(
            readyRows as ReadyOrder[],
            ctx.settingsOf,
            (tableId) => assigned.get(tableId) ?? null,
            ctx.staff,
            now,
          ),
          ...dueNotStarted(waitingRows as WaitingOrder[], ctx.settingsOf, ctx.staff, now),
        ];

        for (const group of groupService(dues, ctx)) {
          try {
            if (await sendGroup(group, now)) report.sent++;
          } catch (err) {
            logger.error('Reminders: service group failed', err, { tenantId: group.tenant.id });
          }
        }

        for (const tenant of ctx.tenants.values()) {
          try {
            report.sent += await scheduled(tenant, ctx, now);
          } catch (err) {
            logger.error('Reminders: scheduled rules failed', err, { tenantId: tenant.id });
          }
        }
      } catch (err) {
        logger.error('Reminders: tick failed', err);
      }
      return report;
    },
  };

  /** Rappels a heure fixe: avant le service, et le bilan du lundi. */
  async function scheduled(
    tenant: TenantRow,
    ctx: NonNullable<Awaited<ReturnType<typeof loadContext>>>,
    now: Date,
  ): Promise<number> {
    const settings = ctx.settingsOf(tenant.id);
    const tz = resolveTenantTimezone(tenant);
    const managers = managersOf(ctx.staff, tenant.id);
    const locale = localeOf(tenant.default_locale);
    let sent = 0;

    /** B86: destinataires qui n'ont pas encore recu ce rappel (ni coupes). */
    const pendingRecipients = async (
      rule: ReminderRule,
      subject: string,
      recipients: StaffMember[],
    ): Promise<StaffMember[]> => {
      const candidates = recipients.filter((r) => !ctx.muted.has(`${r.id}:${rule}`));
      if (!candidates.length) return [];
      const done = await recipientsAlreadySent(tenant.id, rule, subject);
      return candidates.filter((r) => !done.has(r.id));
    };

    const send = async (
      rule: ReminderRule,
      subject: string,
      recipients: StaffMember[],
      message: ReminderMessage,
    ) => {
      for (const recipient of recipients) {
        const ok = await sendGroup(
          {
            tenant,
            recipient,
            rule,
            level: 1,
            subjects: [{ key: subject, label: subject }],
            message: () => message,
          },
          now,
        );
        if (ok) sent++;
      }
    };

    const pre = settings.rules.pre_service_stock
      ? preServiceWindow(tenant.opening_hours, tz, now)
      : null;
    const preTo = pre ? await pendingRecipients('pre_service_stock', pre.ymd, managers) : [];
    if (pre && preTo.length) {
      const facts = await loadStockFacts(supabase, tenant.id);
      if (facts.outOfStock.length || facts.low.length) {
        await send(
          'pre_service_stock',
          pre.ymd,
          preTo,
          preServiceMessage(pre.openAt, facts, locale),
        );
      }
    }

    const week = settings.rules.weekly_coach ? weeklyCoachWindow(tz, now) : null;
    // Le coach hebdomadaire contient du chiffre d'affaires: il va a qui detient
    // le DROIT `reports.money` (reglages du restaurant et par personne compris),
    // pas a un nom de poste. Lecture en panne: echec ferme (`moneyReadersOf`).
    let weekTo: StaffMember[] = [];
    if (week) {
      const { overrides, failed } = await loadPosteOverrides(supabase, tenant.id, STAFF_POSTES);
      weekTo = await pendingRecipients(
        'weekly_coach',
        week.ymd,
        moneyReadersOf(ctx.staff, tenant.id, failed ? null : overrides),
      );
    }
    if (week && weekTo.length) {
      const facts = await loadCoachFacts(supabase, tenant.id, tz, now);
      if (facts && (facts.peak || facts.dropped.length)) {
        await send('weekly_coach', week.ymd, weekTo, coachMessage(facts, locale));
      }
    }
    return sent;
  }
}
