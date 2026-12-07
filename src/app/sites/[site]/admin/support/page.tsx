import { getTranslations } from 'next-intl/server';
import { BookOpen01Icon, HelpCircleIcon } from '@hugeicons/core-free-icons';
import AdminSrTitle from '@/components/admin/AdminSrTitle';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import { SupportContactCard } from '@/components/admin/support/SupportContactCard';
import { SupportGuides } from '@/components/admin/support/SupportGuides';
import { SupportFAQ } from '@/components/admin/support/SupportFAQ';
import { getTenant } from '@/lib/cache';
import { createClient } from '@/lib/supabase/server';
import { supportPhoneLink, supportWhatsAppLink, toSupportContact } from '@/lib/support-contact';
import { BURKINA_PHONE_DISPLAY } from '@/components/marketing/home/whatsapp';
import { loadSupportContact } from '@/services/platform-settings.service';
import { requireAdminMember } from '@/lib/auth/require-admin-permission';
import { adminPageMetadata } from '@/lib/admin-page-metadata';

export async function generateMetadata() {
  return adminPageMetadata('sidebar', 'navSupport');
}

export default async function SupportPage({ params }: { params: Promise<{ site: string }> }) {
  const { site } = await params;
  await requireAdminMember(site);
  const t = await getTranslations('adminSupport');
  const [tenant, saved] = await Promise.all([
    getTenant(site),
    createClient().then(loadSupportContact),
  ]);
  // Le numero regle dans la console fait foi; sinon le numero officiel d'ATTABL.
  const contact = saved ?? toSupportContact(BURKINA_PHONE_DISPLAY);
  const whatsapp = supportWhatsAppLink(
    contact,
    t('whatsappMessage', { restaurant: tenant?.name ?? site }),
  );

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-6 sm:px-6">
      <AdminSrTitle label={t('heading')} />
      <p className="text-sm text-app-text-secondary">{t('intro')}</p>

      <SupportContactCard
        contact={contact}
        whatsappHref={whatsapp}
        phoneHref={supportPhoneLink(contact)}
      />

      <SectionCard icon={BookOpen01Icon} title={t('guidesTitle')} headingLevel="h2">
        <SupportGuides basePath={`/sites/${site}/admin`} />
      </SectionCard>

      <SectionCard icon={HelpCircleIcon} title={t('faqTitle')} headingLevel="h2">
        <SupportFAQ />
      </SectionCard>
    </div>
  );
}
