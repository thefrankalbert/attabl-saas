import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isSuperAdmin } from '@/lib/auth/require-super-admin';
import { enforceMfa, enforcePasswordStepDone, enforcePlateforme } from '@/lib/auth/mfa-guard';
import { PlatformConsole } from '@/components/admin/platform/PlatformConsole';
import { APP_VERSION } from '@/lib/app-version';
import type { PlatformTenantRow, PlatformUserRow } from '@/types/platform-admin.types';
import { loadReminderStats, type ReminderRuleStats } from '@/services/reminders/reminder-stats';
import { logger } from '@/lib/logger';
import { loadDueDates, platformAlertEmail } from '@/services/due-dates.service';
import { THEME_COOKIE, parseDarkTheme, themeFollowsSystem } from '@/lib/admin-shell-prefs';
import type { DueDate } from '@/lib/billing/due-dates';
import { loadKeepOpenCounts } from '@/services/keep-open.service';
import { loadPlatformDashboard } from '@/services/platform-dashboard.service';
import {
  loadMobileMoneyReview,
  type MobileMoneyReview,
} from '@/services/mobile-money-review.service';
import {
  loadPendingActivations,
  type PendingActivations,
} from '@/services/platform-client.service';
import {
  loadCronHeartbeats,
  loadSupportContact,
  type CronHeartbeat,
} from '@/services/platform-settings.service';

export const dynamic = 'force-dynamic';

/**
 * Super-admin (god-mode) operations console.
 *
 * Strictly super-admin only - owners are bounced. Lists every tenant (live,
 * suspended and soft-deleted) plus every admin membership, so the operator can
 * suspend / soft-delete / restore tenants and ban / delete / restore users.
 * Data is read with the service_role client (spans tenants by design).
 */
export default async function PlatformConsolePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect('/login?redirect=/admin/platform');
  if (!(await isSuperAdmin(supabase, user.id))) redirect('/unauthorized');
  enforcePasswordStepDone(user);
  // Double authentification OBLIGATOIRE pour le super administrateur (K6.13):
  // sans facteur -> activation, facteur en session aal1 -> code.
  await enforceMfa(supabase, user, { next: '/admin/platform', requireEnrollment: true });
  await enforcePlateforme(supabase, user, { next: '/admin/platform' });

  const admin = createAdminClient();

  const [tenantsRes, usersRes] = await Promise.all([
    admin
      .from('tenants')
      .select(
        'id, name, slug, subscription_plan, subscription_status, freeze_reason, trial_ends_at, subscription_current_period_end, stripe_subscription_id, is_active, deleted_at, suspended_at, suspend_reason, custom_domain, currency, city, country, created_at',
      )
      // The private platform tenant hosts the super-admin membership; it is not a
      // real storefront and must never appear as a manageable tenant.
      .neq('slug', '__platform')
      .order('created_at', { ascending: false }),
    admin
      .from('admin_users')
      .select(
        'id, email, full_name, postes, tenant_id, is_active, banned_at, ban_reason, deleted_at',
      )
      // Never list platform super-admin operator accounts as manageable staff.
      .not('is_super_admin', 'is', true),
  ]);

  const tenants: PlatformTenantRow[] = (tenantsRes.data as PlatformTenantRow[] | null) ?? [];
  const users: PlatformUserRow[] = (usersRes.data as PlatformUserRow[] | null) ?? [];

  if (usersRes.error) logger.error('Platform console: users read failed', usersRes.error);

  // A failed stats read must not take the console down: null says so on screen.
  let reminderStats: ReminderRuleStats[] | null = null;
  try {
    reminderStats = await loadReminderStats(admin, new Date());
  } catch (err) {
    logger.error('Platform console: reminder stats failed', err);
  }
  let heartbeats: CronHeartbeat[] = [];
  try {
    heartbeats = await loadCronHeartbeats(admin, new Date());
  } catch (err) {
    logger.error('Platform console: cron heartbeats failed', err);
  }
  const supportContact = await loadSupportContact(admin);
  const renderedAt = new Date();
  // null: l'ecran dit que la lecture a echoue, jamais "aucun restaurant".
  let dueDates: DueDate[] | null = null;
  // Les deux lectures ci-dessus ne disent pas leurs erreurs: sans elles, les
  // gestes d'une echeance ne sauraient pas quel restaurant viser.
  if (!tenantsRes.error) {
    try {
      dueDates = await loadDueDates(admin, renderedAt);
    } catch (err) {
      logger.error('Platform console: due dates failed', err);
    }
  } else {
    logger.error('Platform console: tenants read failed', tenantsRes.error);
  }
  let mobileMoneyReview: MobileMoneyReview | null = null;
  try {
    mobileMoneyReview = await loadMobileMoneyReview(admin, renderedAt);
  } catch (err) {
    logger.error('Platform console: mobile money review failed', err);
  }
  // null: la liste dit que les activations en attente sont illisibles.
  let pendingActivations: PendingActivations | null = null;
  try {
    pendingActivations = await loadPendingActivations(admin);
  } catch (err) {
    logger.error('Platform console: pending activations failed', err);
  }
  // null: la fenetre dit que le nombre de prolongations est inconnu.
  let keepOpenCounts: Record<string, number> | null = null;
  try {
    keepOpenCounts = await loadKeepOpenCounts(admin);
  } catch (err) {
    logger.error('Platform console: keep-open counts failed', err);
  }
  const dashboard = await loadPlatformDashboard(
    admin,
    tenantsRes.error ? null : tenants,
    dueDates,
    renderedAt,
  );

  // Meme reglage de theme que le tableau de bord, lu par le serveur.
  const themeCookie = (await cookies()).get(THEME_COOKIE)?.value;

  return (
    <PlatformConsole
      tenants={tenants}
      users={users}
      appVersion={APP_VERSION}
      dueDates={dueDates}
      tenantsFailed={!!tenantsRes.error}
      usersFailed={!!usersRes.error}
      initialDark={parseDarkTheme(themeCookie)}
      followsSystemTheme={themeFollowsSystem(themeCookie)}
      reminderStats={reminderStats}
      heartbeats={heartbeats}
      morningSummaryReady={platformAlertEmail() !== null}
      supportPhone={supportContact?.display ?? ''}
      mobileMoneyReview={mobileMoneyReview}
      renderedAt={renderedAt.toISOString()}
      keepOpenCounts={keepOpenCounts}
      dashboard={dashboard}
      accountName={user.email ?? ''}
      pendingActivations={pendingActivations && pendingActivations.pending}
      pendingTruncated={pendingActivations?.truncated ?? false}
    />
  );
}
