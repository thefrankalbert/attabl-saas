import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { isSuperAdmin } from '@/lib/auth/require-super-admin';
import { enforceMfa, enforcePlateforme } from '@/lib/auth/mfa-guard';
import { enforceRecoveryDone } from '@/lib/auth/recovery-guard';
import { logger } from '@/lib/logger';
import { createBetaFeedbackService, type BetaFeedbackRow } from '@/services/beta-feedback.service';
import { BetaFeedbackConsole } from '@/components/admin/platform/beta-feedback/BetaFeedbackConsole';

export const dynamic = 'force-dynamic';

/**
 * Retours des testeurs de la beta. Super administrateur seulement, en double
 * authentification (meme garde que /admin/platform). La lecture passe par le
 * client de la session : la RLS (`is_super_admin()`, jeton aal2) double le garde.
 */
export default async function BetaFeedbackPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect('/login?redirect=/admin/platform/retours-beta');
  if (!(await isSuperAdmin(supabase, user.id))) redirect('/unauthorized');
  await enforceRecoveryDone(user);
  await enforceMfa(supabase, user, {
    next: '/admin/platform/retours-beta',
    requireEnrollment: true,
  });
  await enforcePlateforme(supabase, user, { next: '/admin/platform/retours-beta' });

  let rows: BetaFeedbackRow[] = [];
  let loadFailed = false;
  try {
    rows = await createBetaFeedbackService(supabase).list();
  } catch (err) {
    logger.error('Beta feedback page: list failed', err);
    loadFailed = true;
  }

  return <BetaFeedbackConsole rows={rows} loadFailed={loadFailed} />;
}
