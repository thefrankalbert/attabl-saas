import { getTranslations } from 'next-intl/server';
import { createClient } from '@/lib/supabase/server';
import { createAnnouncementService } from '@/services/announcement.service';
import { sanitizeTypography } from '@/lib/utils/sanitize-typography';
import { AnnouncementCarousel } from './AnnouncementCarousel';

/**
 * Bandeau des annonces du restaurant (Marketing > Annonces), en tete de toutes
 * les pages de la vitrine. Rien quand aucune annonce n'est en cours.
 */
export async function AnnouncementBanner({ tenantId }: { tenantId: string }) {
  const supabase = await createClient();
  const announcements =
    await createAnnouncementService(supabase).listVisibleAnnouncements(tenantId);
  if (announcements.length === 0) return null;
  const t = await getTranslations('tenant');

  return (
    <AnnouncementCarousel
      label={t('announcementsLabel')}
      items={announcements.map((a) => ({
        id: a.id,
        title: sanitizeTypography(a.title),
        description: a.description ? sanitizeTypography(a.description) : null,
      }))}
    />
  );
}
