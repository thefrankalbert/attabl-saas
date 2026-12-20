'use client';

import dynamic from 'next/dynamic';
import { useLocale, useTranslations } from 'next-intl';
import Image from 'next/image';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Call02Icon,
  Clock01Icon,
  Coins01Icon,
  GlobeIcon,
  HelpCircleIcon,
  InformationCircleIcon,
  Location01Icon,
  Notification01Icon,
  QrCodeIcon,
  Shield01Icon,
} from '@hugeicons/core-free-icons';
import { type DisplayCurrency } from '@/contexts/CurrencyContext';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { SegmentedToggle, SettingsRow, SettingsCard } from './client-settings/SettingsPrimitives';
import { useClientSettings } from './client-settings/useClientSettings';
import { PrivacyModal } from './client-settings/PrivacyModal';
import { AboutModal } from './client-settings/AboutModal';
import { HelpModal } from './client-settings/HelpModal';

const QRScanner = dynamic(() => import('@/components/tenant/QRScanner'), { ssr: false });

// Types

interface ClientSettingsProps {
  tenantSlug: string;
  tenantName: string;
  tenantLogo: string | null;
  tenantDescription?: string | null;
  tenantAddress?: string | null;
  tenantCity?: string | null;
  tenantCountry?: string | null;
  tenantPhone?: string | null;
  isOpen: boolean;
  todayHours?: string | null;
  currency: string;
}

const CURRENCY_OPTIONS: { code: DisplayCurrency; label: string }[] = [
  { code: 'XOF', label: 'FCFA' },
  { code: 'EUR', label: 'EUR' },
  { code: 'USD', label: 'USD' },
];

// Component

export default function ClientSettings({
  tenantSlug,
  tenantName,
  tenantLogo,
  tenantDescription,
  tenantAddress,
  tenantCity,
  tenantCountry,
  tenantPhone,
  isOpen,
  todayHours,
}: ClientSettingsProps) {
  const locale = useLocale();
  const t = useTranslations('tenant');
  const lang = locale.startsWith('fr') ? 'fr' : 'en';

  const {
    displayCurrency,
    supportedCurrencies,
    notificationsSupported,
    notificationsEnabled,
    orderCount,
    showPrivacyModal,
    setShowPrivacyModal,
    showAboutModal,
    setShowAboutModal,
    showHelpModal,
    setShowHelpModal,
    isScannerOpen,
    setIsScannerOpen,
    setLanguage,
    handleCurrencyChange,
    toggleNotifications,
    goToOrderHistory,
    handleQRScan,
  } = useClientSettings(tenantSlug);

  const fullAddress = [tenantAddress, tenantCity].filter(Boolean).join(', ');
  const hasAddress = Boolean(tenantAddress || tenantCity || tenantCountry);
  const addressValue = fullAddress || tenantCountry || t('notAvailable');
  const headerLocation = [tenantCity, tenantCountry].filter(Boolean).join(', ');
  const initials =
    tenantName
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(0, 3)
      .toUpperCase() || 'A';

  // Une seule devise acceptee (ou forfait sans multi-devise): rien a choisir.
  const currencyOptions =
    supportedCurrencies.length <= 1
      ? []
      : CURRENCY_OPTIONS.filter(
          (c) =>
            supportedCurrencies.includes(c.code) ||
            (c.code === 'XOF' && supportedCurrencies.includes('XAF')),
        );

  // Render

  return (
    <div
      className="min-h-full bg-[var(--color-surface-alt)]"
      // Le panier flottant (~60 px de haut) est pose a 28 px au-dessus de la barre
      // d'onglets (--app-tabbar-h): avec 6rem, la carte "A propos" finissait cachee
      // sous lui. La barre elle-meme n'est pas dans cette marge (main s'arrete avant).
      style={{ paddingBottom: 'calc(10.5rem + env(safe-area-inset-bottom, 0px))' }}
    >
      <div className="mx-auto max-w-lg">
        <h1 className="sr-only">{t('settingsTitle')}</h1>
        {/* Header - restaurant identity */}
        <header className="relative overflow-hidden bg-[var(--color-ink)] px-[18px] pb-[22px] pt-5 text-white">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-10 -top-12 h-52 w-52 rounded-full bg-[var(--brand-cta)] opacity-[0.16] blur-[34px]"
          />
          <div className="relative flex items-center gap-3.5">
            <div className="flex h-[52px] w-[52px] shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-modal)] border border-white/20 bg-white/10">
              {tenantLogo ? (
                <Image
                  src={tenantLogo}
                  alt={tenantName}
                  width={52}
                  height={52}
                  className="h-full w-full object-cover"
                  unoptimized={tenantLogo.startsWith('data:') || tenantLogo.startsWith('blob:')}
                />
              ) : (
                <span className="font-mono text-[14px] font-bold tracking-[0.5px]">{initials}</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[18px] font-semibold tracking-[-0.5px]">
                {tenantName}
              </div>
              {tenantDescription && (
                <div className="truncate text-[12px] leading-[1.4] tracking-[-0.1px] text-white/60">
                  {tenantDescription}
                </div>
              )}
              {headerLocation && (
                <div className="truncate text-[12px] leading-[1.4] tracking-[-0.1px] text-white/60">
                  {headerLocation}
                </div>
              )}
            </div>
            <span
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-tag)] px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.3px]',
                isOpen
                  ? 'bg-[var(--brand-cta)] text-[var(--brand-cta-fg)]'
                  : 'bg-white/15 text-white/80',
              )}
            >
              <span
                className={cn('h-1.5 w-1.5 rounded-full', isOpen ? 'bg-white' : 'bg-white/70')}
              />
              {isOpen ? t('venueOpen') : t('venueClosed')}
            </span>
          </div>
        </header>

        <div className="space-y-5 px-3 pt-3.5">
          {/* Shortcut tiles */}
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="ghost"
              onClick={goToOrderHistory}
              className="flex h-auto flex-col items-start gap-2 rounded-[var(--radius-card)] border border-[var(--color-divider)] bg-white p-[14px] hover:bg-[var(--color-surface-alt)]"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-search)] bg-[var(--color-surface-alt)] text-[var(--color-ink)]">
                <HugeiconsIcon icon={Clock01Icon} size={16} strokeWidth={1.8} className="h-4 w-4" />
              </span>
              <span className="text-left">
                <span className="block text-[13.5px] font-semibold tracking-[-0.2px] text-[var(--color-ink)]">
                  {t('ordersTitle')}
                </span>
                <span className="mt-px block text-[11px] text-[var(--color-ink-muted)]">
                  {t('ordersCountValue', { count: orderCount })}
                </span>
              </span>
            </Button>
            <Button
              variant="ghost"
              onClick={() => setIsScannerOpen(true)}
              className="flex h-auto flex-col items-start gap-2 rounded-[var(--radius-card)] border border-[var(--color-divider)] bg-white p-[14px] hover:bg-[var(--color-surface-alt)]"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-search)] bg-[var(--color-surface-alt)] text-[var(--color-ink)]">
                <HugeiconsIcon icon={QrCodeIcon} size={16} strokeWidth={1.8} className="h-4 w-4" />
              </span>
              <span className="text-left">
                <span className="block text-[13.5px] font-semibold tracking-[-0.2px] text-[var(--color-ink)]">
                  {t('scanQrShort')}
                </span>
                <span className="mt-px block text-[11px] text-[var(--color-ink-muted)]">
                  {t('changeTable')}
                </span>
              </span>
            </Button>
          </div>

          {/* Preferences */}
          <SettingsCard title={t('preferencesSection')}>
            <div className="flex items-center gap-3 px-[14px] py-[13px]">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-search)] bg-[var(--color-surface-alt)] text-[var(--color-ink)]">
                <HugeiconsIcon
                  icon={GlobeIcon}
                  size={18}
                  strokeWidth={1.5}
                  className="h-[18px] w-[18px]"
                />
              </span>
              <span className="flex-1 text-[13.5px] font-semibold tracking-[-0.2px] text-[var(--color-ink)]">
                {t('languageLabel')}
              </span>
              <SegmentedToggle
                options={[
                  { value: 'fr', label: 'FR' },
                  { value: 'en', label: 'EN' },
                ]}
                active={lang}
                onSelect={setLanguage}
                label={t('languageLabel')}
              />
            </div>

            {currencyOptions.length > 1 && (
              <div className="flex items-center gap-3 px-[14px] py-[13px]">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-search)] bg-[var(--color-surface-alt)] text-[var(--color-ink)]">
                  <HugeiconsIcon
                    icon={Coins01Icon}
                    size={18}
                    strokeWidth={1.5}
                    className="h-[18px] w-[18px]"
                  />
                </span>
                <span className="flex-1 text-[13.5px] font-semibold tracking-[-0.2px] text-[var(--color-ink)]">
                  {t('currencyLabel')}
                </span>
                <SegmentedToggle
                  options={currencyOptions.map((c) => ({ value: c.code, label: c.label }))}
                  active={displayCurrency === 'XAF' ? 'XOF' : displayCurrency}
                  onSelect={handleCurrencyChange}
                  label={t('currencyLabel')}
                />
              </div>
            )}

            <SettingsRow
              icon={
                <HugeiconsIcon
                  icon={Notification01Icon}
                  size={18}
                  strokeWidth={1.5}
                  className="h-[18px] w-[18px]"
                />
              }
              label={t('notificationsLabel')}
              subtitle={
                notificationsSupported
                  ? t('notificationsTrackingSub')
                  : t('notificationsNotSupported')
              }
              onClick={toggleNotifications}
              disabled={!notificationsSupported}
              switchChecked={notificationsEnabled}
              trailing={
                <span
                  className={cn(
                    'flex h-[22px] w-[38px] items-center rounded-full p-[2px] transition-colors',
                    notificationsEnabled ? 'bg-[var(--brand-cta)]' : 'bg-[var(--color-ink-soft)]',
                  )}
                >
                  <span
                    className="h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_2px_0_rgba(26,26,26,0.2)] transition-transform"
                    style={{
                      transform: notificationsEnabled ? 'translateX(16px)' : 'translateX(0)',
                    }}
                  />
                </span>
              }
            />
          </SettingsCard>

          {/* Restaurant */}
          {(hasAddress || tenantPhone || todayHours) && (
            <SettingsCard title={t('restaurantSection')}>
              {hasAddress && (
                <SettingsRow
                  icon={
                    <HugeiconsIcon
                      icon={Location01Icon}
                      size={18}
                      strokeWidth={1.5}
                      className="h-[18px] w-[18px]"
                    />
                  }
                  label={t('addressLabel')}
                  subtitle={addressValue}
                  onClick={() => {
                    window.open(
                      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                        [tenantName, fullAddress || tenantCountry].filter(Boolean).join(' '),
                      )}`,
                      '_blank',
                      'noopener,noreferrer',
                    );
                  }}
                />
              )}
              {tenantPhone && (
                <SettingsRow
                  icon={
                    <HugeiconsIcon
                      icon={Call02Icon}
                      size={18}
                      strokeWidth={1.5}
                      className="h-[18px] w-[18px]"
                    />
                  }
                  label={t('phoneLabel')}
                  subtitle={tenantPhone}
                  onClick={() => {
                    window.location.href = `tel:${tenantPhone}`;
                  }}
                />
              )}
              {todayHours && (
                <SettingsRow
                  icon={
                    <HugeiconsIcon
                      icon={Clock01Icon}
                      size={18}
                      strokeWidth={1.5}
                      className="h-[18px] w-[18px]"
                    />
                  }
                  label={t('hoursLabel')}
                  subtitle={`${t('hoursTodayLabel')} - ${todayHours}`}
                  trailing={<span />}
                />
              )}
            </SettingsCard>
          )}

          {/* Support (kept per product decision: privacy is useful/legal) */}
          <SettingsCard title={t('supportSection')}>
            <SettingsRow
              icon={
                <HugeiconsIcon
                  icon={HelpCircleIcon}
                  size={18}
                  strokeWidth={1.5}
                  className="h-[18px] w-[18px]"
                />
              }
              label={t('helpAndSupport')}
              subtitle={t('helpAndSupportSubtitle')}
              onClick={() => setShowHelpModal(true)}
            />
            <SettingsRow
              icon={
                <HugeiconsIcon
                  icon={Shield01Icon}
                  size={18}
                  strokeWidth={1.5}
                  className="h-[18px] w-[18px]"
                />
              }
              label={t('privacyPolicy')}
              subtitle={t('privacySubtitle')}
              onClick={() => setShowPrivacyModal(true)}
            />
            <SettingsRow
              icon={
                <HugeiconsIcon
                  icon={InformationCircleIcon}
                  size={18}
                  strokeWidth={1.5}
                  className="h-[18px] w-[18px]"
                />
              }
              label={t('aboutLabel')}
              subtitle={tenantName}
              onClick={() => setShowAboutModal(true)}
            />
          </SettingsCard>

          {/* Footer */}
          <div className="space-y-1 pb-4 pt-1 text-center">
            <p className="text-[11px] font-medium text-[var(--color-ink-muted)]">
              {t('poweredBy')}
            </p>
            <p className="text-[11px] font-medium text-[var(--color-ink-muted)]">
              {t('appVersion')}
            </p>
          </div>
        </div>
      </div>

      {/* QR Scanner */}
      {isScannerOpen && (
        <QRScanner
          isOpen={isScannerOpen}
          onClose={() => setIsScannerOpen(false)}
          onScan={handleQRScan}
          tenantName={tenantName}
          isOpen_venue={isOpen}
        />
      )}

      {/* Privacy Modal */}
      {showPrivacyModal && <PrivacyModal onClose={() => setShowPrivacyModal(false)} />}

      {/* About Modal */}
      {showAboutModal && (
        <AboutModal
          name={tenantName}
          description={tenantDescription}
          address={fullAddress}
          phone={tenantPhone}
          onClose={() => setShowAboutModal(false)}
        />
      )}

      {/* Help Modal */}
      {showHelpModal && (
        <HelpModal tenantName={tenantName} onClose={() => setShowHelpModal(false)} />
      )}
    </div>
  );
}
