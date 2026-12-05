'use client';

import { useState, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import {
  Download01Icon,
  PaintBoardIcon,
  PaintBrush01Icon,
  Store01Icon,
  MenuRestaurantIcon,
  TableIcon,
  TextFontIcon,
  UserCheck01Icon,
} from '@hugeicons/core-free-icons';
import type { IconSvgElement } from '@hugeicons/react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { LaunchQR } from '@/components/qr/LaunchQR';
import { onboardingDataToQRConfig } from '@/lib/qr/onboarding-qr-config';
import { getSegmentFeatures } from '@/lib/segment-features';
import { getTenantUrl } from '@/lib/constants';
import type { OnboardingData } from '@/app/onboarding/page';
import { findZoneIssues } from '@/lib/validations/onboarding.schema';
import { LaunchSummaryCard } from './launch/LaunchSummaryCard';
import { LaunchMenuUrl } from './launch/LaunchMenuUrl';
import { LaunchDashboardNote } from './launch/LaunchDashboardNote';
import { LaunchStyleTab } from './launch/LaunchStyleTab';
import { LaunchTextTab } from './launch/LaunchTextTab';
import { Ico, StepTitle } from './onboarding-ui';

interface LaunchStepProps {
  data: OnboardingData;
  updateData: (data: Partial<OnboardingData>) => void;
  variant?: 'qr' | 'summary';
}

type LaunchTab = 'style' | 'text' | 'export';

export function LaunchStep({ data, updateData, variant = 'qr' }: LaunchStepProps) {
  const t = useTranslations('onboarding');
  const [activeTab, setActiveTab] = useState<LaunchTab>('style');

  const showQr = variant === 'qr';
  const showSummary = variant === 'summary';

  const menuUrl = data.tenantSlug ? getTenantUrl(data.tenantSlug) : 'https://attabl.com';

  const features = getSegmentFeatures(data.establishmentType);
  // Contre-audit 3 et 4: une zone en doublon bloque le lancement; l'ecran le dit.
  const tablesBlocked =
    features.showTables &&
    data.tableConfigMode !== 'skip' &&
    findZoneIssues(data.tableZones ?? []).length > 0;
  const completedItems = [
    { label: t('checkAccountCreated'), done: true, icon: UserCheck01Icon },
    { label: t('checkIdentityConfigured'), done: !!data.establishmentType, icon: Store01Icon },
    ...(features.showTables
      ? [
          {
            label: tablesBlocked ? t('checkTablesToFix') : t('checkTablesConfigured'),
            done: data.tableConfigMode !== 'skip' && !tablesBlocked,
            blocked: tablesBlocked,
            icon: TableIcon,
          },
        ]
      : []),
    { label: t('checkBrandingCustomized'), done: !!data.primaryColor, icon: PaintBoardIcon },
    {
      label: t('checkMenuInitialized'),
      done: data.menuOption !== 'skip',
      icon: MenuRestaurantIcon,
    },
  ];

  const accentColor = data.primaryColor || '#000';

  const tabs: Array<{ id: LaunchTab; icon: IconSvgElement; label: string }> = [
    { id: 'style', icon: PaintBrush01Icon, label: t('qrStyleTab') },
    { id: 'text', icon: TextFontIcon, label: t('qrTextTab') },
    { id: 'export', icon: Download01Icon, label: t('qrExportTab') },
  ];

  const qrConfig = useMemo(() => onboardingDataToQRConfig(data), [data]);

  return (
    <>
      <StepTitle
        title={
          showSummary ? t(tablesBlocked ? 'launchTitleBlocked' : 'launchTitle') : t('qrStepTitle')
        }
        subtitle={
          showSummary
            ? t(tablesBlocked ? 'launchSubtitleBlocked' : 'launchSubtitle')
            : t('qrStepSubtitle')
        }
      />

      {/* Summary Card -- Full width */}
      {showSummary && (
        <LaunchSummaryCard data={data} accentColor={accentColor} completedItems={completedItems} />
      )}

      {/* Menu URL */}
      {showSummary && <LaunchMenuUrl menuUrl={menuUrl} accentColor={accentColor} />}

      {/* LaunchQR export for summary variant */}
      {showSummary && (
        <div className="mb-6">
          <LaunchQR
            config={qrConfig}
            url={menuUrl}
            tenantName={data.tenantName}
            logoUrl={data.logoUrl || undefined}
          />
        </div>
      )}

      {/* Dashboard handoff - names where the launch lands the user */}
      {showSummary && <LaunchDashboardNote />}

      {/* QR Customization */}
      {showQr && (
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as LaunchTab)}>
          <TabsList className="mb-6 grid h-auto w-full grid-cols-3">
            {tabs.map((tab) => (
              <TabsTrigger key={tab.id} value={tab.id} className="min-h-11 gap-2 sm:min-h-9">
                <Ico icon={tab.icon} size={14} />
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="style">
            <LaunchStyleTab data={data} updateData={updateData} />
          </TabsContent>

          <TabsContent value="text">
            <LaunchTextTab data={data} updateData={updateData} />
          </TabsContent>

          <TabsContent value="export">
            <LaunchQR
              config={qrConfig}
              url={menuUrl}
              tenantName={data.tenantName}
              logoUrl={data.logoUrl || undefined}
            />
          </TabsContent>
        </Tabs>
      )}
    </>
  );
}
