import type { PlatformTenantRow, PlatformUserRow } from '@/types/platform-admin.types';
import type { ReminderRuleStats } from '@/services/reminders/reminder-stats';
import type { DueDate } from '@/lib/billing/due-dates';
import type { RenewalWait } from '@/services/keep-open.service';
import type { MobileMoneyReview } from '@/services/mobile-money-review.service';
import type { CronHeartbeat } from '@/services/platform-settings.service';

export interface PlatformConsoleProps {
  tenants: PlatformTenantRow[];
  users: PlatformUserRow[];
  /** Deploy sha this bundle was built from; drives the update-available control. */
  appVersion?: string;
  /** Lectures ratees : jamais "aucun restaurant" ni "0 compte". */
  tenantsFailed?: boolean;
  usersFailed?: boolean;
  /** Echeances, la plus pressante d'abord (null si lecture impossible). */
  dueDates: DueDate[] | null;
  reminderStats: ReminderRuleStats[];
  heartbeats: CronHeartbeat[];
  morningSummaryReady: boolean;
  supportPhone: string;
  /** Paiements d'abonnement Orange Money a regarder (null si lecture impossible). */
  mobileMoneyReview: MobileMoneyReview | null;
  /** Heure du rendu serveur (ISO), pour juger le silence du telephone. */
  renderedAt: string;
  /** Combien de fois chaque restaurant a deja ete garde ouvert (null si illisible). */
  keepOpenCounts: Record<string, number> | null;
  renewalWaits: Record<string, RenewalWait>;
  /** Restaurants crees par la console dont le gerant n'a pas active son compte: id -> date du dernier lien. */
  pendingActivations: Record<string, string>;
  /** Plus d'activations en attente que la console n'en verifie (les plus anciennes sans badge). */
  pendingTruncated: boolean;
  /** Theme du tableau de bord, lu dans son cookie par le serveur. */
  initialDark?: boolean;
  followsSystemTheme?: boolean;
}
