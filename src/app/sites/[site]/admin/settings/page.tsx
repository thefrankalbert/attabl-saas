import { getTenant } from '@/lib/cache';
import { SettingsForm } from '@/components/admin/settings/SettingsForm';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { redirectToLogin, redirectToUnauthorized } from '@/lib/auth/redirect-to-main';

export const dynamic = 'force-dynamic';

import { parseSettingsTab } from '@/lib/settings-tabs';
import { requireAdminPermission } from '@/lib/auth/require-admin-permission';
import { DEFAULT_PAYMENT_METHODS, paymentCountryOf } from '@/lib/payments/methods';
import { parseEstablishmentDetails } from '@/lib/validations/establishment-details.schema';
import { teamSizeSchema } from '@/lib/validations/establishment.schema';
import { getTranslations } from 'next-intl/server';
import AdminSrTitle from '@/components/admin/AdminSrTitle';
import { parseReminderSettings } from '@/lib/validations/reminders.schema';
import { adminPageMetadata } from '@/lib/admin-page-metadata';
import { resolvePageTenantSlug } from '@/lib/auth/page-tenant-slug';

export async function generateMetadata() {
  return adminPageMetadata('sidebar', 'navSettings');
}

interface SettingsPageProps {
  params: Promise<{ site: string }>;
  searchParams: Promise<{ tab?: string }>;
}

export default async function SettingsPage({ params, searchParams }: SettingsPageProps) {
  const { site } = await params;
  const tTitle = await getTranslations('sidebar');
  await requireAdminPermission(site, 'settings.edit');
  const sp = await searchParams;
  const initialTab = parseSettingsTab(sp.tab);
  const tenantSlug = await resolvePageTenantSlug(site);

  const tenant = await getTenant(tenantSlug);

  if (!tenant) notFound();

  // Auth + tenant membership guard (defense-in-depth alongside the admin layout).
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirectToLogin();
  }
  const { data: adminUser } = await supabase
    .from('admin_users')
    .select('id')
    .eq('user_id', user.id)
    .eq('tenant_id', tenant.id)
    .eq('is_active', true)
    .is('deleted_at', null)
    .maybeSingle();
  if (!adminUser) {
    redirectToUnauthorized();
  }

  // Read apart from the cached tenant select (shared by every admin page), so
  // this column only concerns this page. A failed read THROWS: the form always
  // sends the details back on save, so showing "none" here would wipe the
  // stored ones at the next save.
  const { data: detailsRow, error: detailsError } = await supabase
    .from('tenants')
    .select(
      'establishment_details, taille_equipe, service_day_start_hour, qr_orders_require_validation, takeaway_orders_direct_to_kitchen, category_illustrations',
    )
    .eq('id', tenant.id)
    .maybeSingle();
  if (detailsError) {
    throw new Error(`settings: establishment_details read failed: ${detailsError.message}`);
  }

  // D7: la devise est figee des la premiere commande. Une erreur de lecture
  // laisse la liste ouverte : la base refuse de toute facon, avec un message.
  const { data: oneOrder } = await supabase
    .from('orders')
    .select('id')
    .eq('tenant_id', tenant.id)
    .limit(1);
  const hasOrders = (oneOrder ?? []).length > 0;

  // Absent row = defaults (the restaurant never changed its reminders).
  // A failed read THROWS, like the details above: showing defaults here would
  // overwrite the stored reminder settings at the next save.
  const { data: reminderRow, error: reminderError } = await supabase
    .from('reminder_settings')
    .select('config')
    .eq('tenant_id', tenant.id)
    .maybeSingle();
  if (reminderError) {
    throw new Error(`settings: reminder_settings read failed: ${reminderError.message}`);
  }

  return (
    <div className="flex flex-col w-full">
      <AdminSrTitle label={tTitle('navSettings')} />
      <SettingsForm
        initialTab={initialTab}
        initialReminderSettings={parseReminderSettings(reminderRow?.config)}
        initialPaymentMethods={tenant.enabled_payment_methods ?? DEFAULT_PAYMENT_METHODS}
        paymentCountry={paymentCountryOf(tenant)}
        tenant={{
          id: tenant.id,
          slug: tenant.slug,
          name: tenant.name,
          description: tenant.description,
          logo_url: tenant.logo_url,
          primary_color: tenant.primary_color,
          secondary_color: tenant.secondary_color,
          address: tenant.address,
          city: tenant.city,
          country: tenant.country,
          phone: tenant.phone,
          establishment_type: tenant.establishment_type,
          taille_equipe: teamSizeSchema.safeParse(detailsRow?.taille_equipe).data ?? null,
          table_count: tenant.table_count,
          establishment_details: parseEstablishmentDetails(detailsRow?.establishment_details),
          notification_sound_id: tenant.notification_sound_id,
          currency: tenant.currency,
          supported_currencies: tenant.supported_currencies,
          custom_domain: tenant.custom_domain,
          enable_tax: tenant.enable_tax,
          tax_rate: tenant.tax_rate,
          enable_service_charge: tenant.enable_service_charge,
          service_charge_rate: tenant.service_charge_rate,
          enable_coupons: tenant.enable_coupons,
          bar_display_enabled: tenant.bar_display_enabled,
          service_day_start_hour: detailsRow?.service_day_start_hour ?? undefined,
          idle_timeout_minutes: tenant.idle_timeout_minutes,
          screen_lock_mode: tenant.screen_lock_mode,
          qr_orders_require_validation: detailsRow?.qr_orders_require_validation === true,
          takeaway_orders_direct_to_kitchen: detailsRow?.takeaway_orders_direct_to_kitchen === true,
          category_illustrations: detailsRow?.category_illustrations !== false,
          has_orders: hasOrders,
          opening_hours: tenant.opening_hours,
        }}
      />
    </div>
  );
}
