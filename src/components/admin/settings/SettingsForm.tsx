'use client';

import { useCallback } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  FloppyDiskIcon,
  GridViewIcon,
  Loading03Icon,
  Store01Icon,
  UserGroupIcon,
} from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useSettingsData } from '@/hooks/useSettingsData';
import type { SettingsTenant } from '@/hooks/useSettingsData';
import { SoundSettings } from './SoundSettings';
import { useTranslations } from 'next-intl';
import RoleGuard from '@/components/admin/RoleGuard';
import { usePermissions } from '@/hooks/usePermissions';
import { parseSettingsTab, type SettingsTab } from '@/lib/settings-tabs';

// Feature components
import SettingsIdentity from '@/components/features/settings/SettingsIdentity';
import SettingsBranding from '@/components/features/settings/SettingsBranding';
import SettingsBilling from '@/components/features/settings/SettingsBilling';
import SettingsSecurity from '@/components/features/settings/SettingsSecurity';
import SettingsContact from '@/components/features/settings/SettingsContact';
import SettingsOpeningHours from '@/components/features/settings/SettingsOpeningHours';
import { PushOptIn } from '@/components/admin/PushOptIn';
import { ReminderSettingsPanel } from './ReminderSettingsPanel';
import type { ReminderSettings } from '@/lib/validations/reminders.schema';
import { usePendingPhotoGuard } from '@/components/shared/pending-image-upload';

// --- Types -------------------------------------------------

interface SettingsFormProps {
  tenant: SettingsTenant;
  initialPaymentMethods: string[];
  /** Country the payment methods follow, null while the onboarding is unfinished. */
  paymentCountry: string | null;
  initialTab: SettingsTab;
  initialReminderSettings: ReminderSettings;
}

const TAB_CONFIG: { key: SettingsTab; labelKey: string }[] = [
  { key: 'identity', labelKey: 'tabIdentity' },
  { key: 'branding', labelKey: 'tabBranding' },
  { key: 'billing', labelKey: 'tabBilling' },
  { key: 'hours', labelKey: 'tabHours' },
  { key: 'sounds', labelKey: 'tabSounds' },
  { key: 'security', labelKey: 'tabSecurity' },
  { key: 'contact', labelKey: 'tabContact' },
  { key: 'reminders', labelKey: 'tabReminders' },
];

// --- Main Component ----------------------------------------

export function SettingsForm({
  tenant,
  initialPaymentMethods,
  paymentCountry,
  initialTab,
  initialReminderSettings,
}: SettingsFormProps) {
  const t = useTranslations('settings');
  const tc = useTranslations('common');
  const photoPending = usePendingPhotoGuard();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // The active tab lives in the URL (?tab=), read on the client so a tab click
  // never waits for the server.
  const activeTab = searchParams
    ? parseSettingsTab(searchParams.get('tab') ?? undefined)
    : initialTab;
  // La page s'ouvre sur `settings.edit` (admin-route-permissions.ts) et le
  // formulaire est enveloppe par `RoleGuard permission="settings.edit"`: sans ce
  // droit il n'est jamais rendu, donc il n'a pas de mode lecture seule.
  const { isOwner } = usePermissions();
  // Owner decision (2026-11-09): only the owner edits permissions. An admin
  // holds settings.edit, so the link must not hang on it alone: it led him to
  // an "access denied" page.
  const canEditPermissions = isOwner;

  const handleTabChange = useCallback(
    (value: string) => {
      const params = new URLSearchParams();
      if (value !== 'identity') {
        params.set('tab', value);
      }
      const qs = params.toString();
      // Every tab is already rendered on the page: update the URL without a
      // navigation. router.push re-fetched the whole settings page from the
      // server on every tab click (seconds on a weak mobile network). The App
      // Router keeps useSearchParams in sync with history.pushState, and Back
      // still steps through the tabs.
      window.history.pushState(null, '', qs ? `${pathname}?${qs}` : pathname);
    },
    [pathname],
  );

  const {
    form,
    logoPreview,
    saving,
    selectedSoundId,
    setSelectedSoundId,
    hasUnsavedChanges,
    handleLogoChange,
    handleLogoRemove,
    onSubmit,
    onValidationError,
  } = useSettingsData(tenant);

  return (
    <RoleGuard permission="settings.edit">
      <form
        onSubmit={(e) => {
          if (photoPending()) {
            e.preventDefault();
            return;
          }
          void form.handleSubmit(onSubmit, onValidationError)(e);
        }}
        className="flex flex-col"
      >
        {/* Acces aux trois pages de gestion: une rangee compacte qui passe a la ligne quand la largeur manque. */}
        <div className="mb-3 flex flex-wrap items-center gap-2 sm:mb-4">
          <p className="mr-1 text-sm font-medium text-app-text">{t('management.title')}</p>
          <Button asChild variant="outline" size="sm">
            <Link href={`${pathname}/espaces`}>
              <HugeiconsIcon icon={Store01Icon} strokeWidth={1.5} size={16} />
              {t('management.espaces')}
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={`${pathname}/tables`}>
              <HugeiconsIcon icon={GridViewIcon} strokeWidth={1.5} size={16} />
              {t('management.tables')}
            </Link>
          </Button>
          {canEditPermissions && (
            <Button asChild variant="outline" size="sm">
              <Link href={`${pathname}/permissions`}>
                <HugeiconsIcon icon={UserGroupIcon} strokeWidth={1.5} size={16} />
                {t('management.permissions')}
              </Link>
            </Button>
          )}
        </div>

        <Tabs value={activeTab} onValueChange={handleTabChange} className="flex flex-col">
          {/* Sous md, un Select pilote le meme onglet actif (8 onglets ne tiennent pas
              sur un telephone). A partir de md, la rangee d'onglets est dans un ScrollArea
              shadcn : quand la barre laterale depliee lui prend la place (768-912 px),
              elle defile au lieu d'etre coupee. */}
          <Select value={activeTab} onValueChange={handleTabChange}>
            <SelectTrigger aria-label={t('tabsMenuLabel')} className="w-full md:hidden">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TAB_CONFIG.map(({ key, labelKey }) => (
                <SelectItem key={key} value={key}>
                  {t(labelKey)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <ScrollArea className="hidden md:block">
            <TabsList className="flex h-auto w-max min-w-full justify-start gap-0 rounded-none border-b border-app-border bg-transparent p-0">
              {TAB_CONFIG.map(({ key, labelKey }) => (
                <TabsTrigger
                  key={key}
                  value={key}
                  className="whitespace-nowrap rounded-none focus-visible:ring-inset focus-visible:ring-offset-0 border-b-2 border-transparent px-2 lg:px-3 xl:px-4 py-3 min-h-[44px] text-sm font-medium text-app-text-secondary transition-colors hover:text-app-text data-[state=active]:border-accent data-[state=active]:bg-transparent data-[state=active]:text-app-text data-[state=active]:font-semibold data-[state=active]:shadow-none"
                >
                  {t(labelKey)}
                </TabsTrigger>
              ))}
            </TabsList>
            <ScrollBar orientation="horizontal" />
          </ScrollArea>

          <div className="mt-4 sm:mt-6">
            {/* Identity tab (includes domain + language) */}
            <SettingsIdentity
              form={form}
              tenant={tenant}
              logoPreview={logoPreview}
              saving={saving}
              onLogoChange={handleLogoChange}
              onLogoRemove={handleLogoRemove}
              t={t}
            />

            {/* Branding tab */}
            <SettingsBranding form={form} t={t} />

            {/* Billing tab */}
            <SettingsBilling
              form={form}
              t={t}
              initialPaymentMethods={initialPaymentMethods}
              country={paymentCountry}
              currencyLocked={tenant.has_orders === true}
            />

            {/* Opening hours tab */}
            <SettingsOpeningHours form={form} t={t} />

            {/* Sounds tab */}
            <TabsContent value="sounds" className="mt-0 space-y-6">
              <SoundSettings
                currentSoundId={selectedSoundId}
                onSoundChange={setSelectedSoundId}
                tenantId={tenant.id}
                tenantSlug={tenant.slug}
              />
              <PushOptIn tenantId={tenant.id} />
            </TabsContent>

            {/* Security tab */}
            <SettingsSecurity form={form} t={t} tenantSlug={tenant.slug} tenantName={tenant.name} />

            {/* Contact tab */}
            <SettingsContact form={form} t={t} />

            {/* Reminders tab: its own save (the reminders live outside this form). */}
            <ReminderSettingsPanel
              initial={initialReminderSettings}
              hasOpeningHours={Object.keys(tenant.opening_hours ?? {}).length > 0}
            />
          </div>
        </Tabs>

        {/* Actions - visible only when there are unsaved changes */}
        {(hasUnsavedChanges || saving) && (
          <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom,0px))] z-10 mt-4 flex justify-end gap-4 border-t border-app-border bg-app-bg pt-4 pb-4 md:bottom-0">
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? (
                <>
                  <HugeiconsIcon
                    icon={Loading03Icon}
                    strokeWidth={1.5}
                    size={16}
                    className="animate-spin motion-reduce:animate-none"
                  />
                  {tc('saving')}
                </>
              ) : (
                <>
                  <HugeiconsIcon icon={FloppyDiskIcon} strokeWidth={1.5} size={16} />
                  {tc('saveChanges')}
                </>
              )}
            </Button>
          </div>
        )}
      </form>
    </RoleGuard>
  );
}
