'use client';

import { useState, useMemo, useRef, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useQRDesignConfig } from '@/hooks/useQRDesignConfig';
import { useMarkQrReprinted } from '@/hooks/useMarkQrReprinted';
import { QRCustomizerLayout } from '@/components/qr/QRCustomizerLayout';
import { QRPreview } from '@/components/qr/QRPreview';
import { QRExportBar } from '@/components/qr/QRExportBar';
import { Download01Icon, QrCode01Icon } from '@hugeicons/core-free-icons';
import { buildQRUrl } from '@/lib/qr/build-qr-url';
import { groupTablesByZone } from '@/lib/qr/group-tables';
import { BatchQRPreview, type QRMenu } from '@/components/qr/BatchQRPreview';
import { QRAssignmentPanel, type QRDesignSummary } from '@/components/admin/qr/QRAssignmentPanel';
import { QRExportPanel } from '@/components/qr/QRExportPanel';
import { QRGuideDialog } from '@/components/qr/QRGuideDialog';
import { QRChooseStep } from './QRChooseStep';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { Table, Zone } from '@/types/admin.types';

/** The four steps, in order, with the one-line help shown under the tabs. */
const STEPS = [
  { value: 'choose', label: 'tabChoose', hint: 'guideStep1Body' },
  { value: 'customize', label: 'tabCustomize', hint: 'guideStep2Body' },
  { value: 'assign', label: 'tabAssign', hint: 'assignIntro' },
  { value: 'download', label: 'tabDownload', hint: 'guideStep4Body' },
] as const;

interface QRCodePageProps {
  tenant: {
    name: string;
    slug: string;
    logoUrl?: string;
    primaryColor: string;
  };
  menuUrl: string;
  zones: Zone[];
  tables: Table[];
  menus: QRMenu[];
  designs: QRDesignSummary[];
  tenantId: string;
  /** D5: signed QR token of each table, by table id (server-computed). */
  tableTokens: Record<string, string>;
  /** D5: false when the server cannot sign table QR codes. */
  signingReady: boolean;
  /** S3: the viewer cannot manage QR codes, so no table QR (nor token) is sent. */
  tableQrRestricted?: boolean;
  /**
   * M1: set when the plan does not include QR customization. Shown in place of
   * the Customize and Assign tabs; downloads then use the default design.
   */
  customizationWall?: ReactNode;
}

export function QRCodePage({
  tenant,
  menuUrl,
  zones,
  tables,
  menus,
  designs,
  tenantId,
  tableTokens,
  signingReady,
  tableQrRestricted = false,
  customizationWall,
}: QRCodePageProps) {
  const t = useTranslations('qrCodes');
  const [selectedTableId, setSelectedTableId] = useState<string>('');
  const [selectedMenuId, setSelectedMenuId] = useState<string>('');
  const [step, setStep] = useState(0);
  const downloadPreviewRef = useRef<HTMLDivElement>(null);

  // QR Design Config (centralized state for customizer)
  const { config, updateField, setTemplate, hydrate } = useQRDesignConfig(tenant.primaryColor);
  // Which saved design is loaded in the editor (null = a new/unsaved design).
  const [currentDesignId, setCurrentDesignId] = useState<string | null>(null);

  // Group tables by zone (shared util)
  const tablesByZone = useMemo(() => groupTablesByZone(zones, tables), [zones, tables]);

  // Compute selected table/menu objects
  const selectedTable = tables.find((tbl) => tbl.id === selectedTableId);
  const selectedMenu = menus.find((m) => m.id === selectedMenuId);

  // Build dynamic QR URL
  const qrUrl = buildQRUrl(
    menuUrl,
    selectedTable?.table_number || undefined,
    selectedMenu?.slug || undefined,
    selectedTable ? tableTokens[selectedTable.id] : undefined,
  );

  const qrReprinted = useMarkQrReprinted(tenantId, selectedTable?.id, tableTokens);
  // Subtitle for the QR code (display_name for human readability)
  const qrSubtitle = selectedTable
    ? selectedTable.display_name || selectedTable.table_number
    : undefined;

  return (
    <div className="flex flex-col">
      {/* Title kept for screen readers only - the nav + tabs already say where
          you are, so we don't repeat a heading + subtitle on screen. */}
      <h1 className="sr-only">{t('title')}</h1>

      {/* --- Tabs Navigation --- */}
      <Tabs
        value={STEPS[step].value}
        onValueChange={(v) => setStep(STEPS.findIndex((s) => s.value === v))}
      >
        {/* Phone: the four tabs share a full-width line (smaller text) and the
            Guide button wraps below; next to it they were cut mid-word. */}
        <div className="flex flex-wrap lg:flex-nowrap items-center justify-end gap-2">
          <TabsList className="h-12 w-full lg:w-auto lg:flex-1 min-w-0 justify-start overflow-x-auto scrollbar-hide">
            {STEPS.map(({ value, label }, i) => (
              <TabsTrigger
                key={value}
                value={value}
                className="h-10 flex-1 gap-2 px-1.5 text-xs sm:px-3 sm:text-sm"
              >
                <Badge
                  aria-hidden="true"
                  variant={i === step ? 'default' : 'outline'}
                  className="hidden h-5 w-5 justify-center p-0 sm:inline-flex"
                >
                  {i + 1}
                </Badge>
                {t(label)}
              </TabsTrigger>
            ))}
          </TabsList>
          <QRGuideDialog tenantSlug={tenant.slug} />
        </div>
        <p className="my-3 text-sm text-app-text-secondary">{t(STEPS[step].hint)}</p>

        {/* --- Tab: Choose --- */}
        <TabsContent value="choose">
          <QRChooseStep
            tenant={tenant}
            menuUrl={menuUrl}
            tables={tables}
            menus={menus}
            tablesByZone={tablesByZone}
            selectedTable={selectedTable}
            selectedMenu={selectedMenu}
            selectedTableId={selectedTableId}
            selectedMenuId={selectedMenuId}
            onTableChange={setSelectedTableId}
            onMenuChange={setSelectedMenuId}
            qrUrl={qrUrl}
            qrSubtitle={qrSubtitle}
            config={config}
            tenantId={tenantId}
            signingReady={signingReady}
            tableQrRestricted={tableQrRestricted}
          />
        </TabsContent>

        {/* --- Tab: Customize --- */}
        <TabsContent value="customize">
          {customizationWall ?? (
            <QRCustomizerLayout
              config={config}
              updateField={updateField}
              setTemplate={setTemplate}
              url={qrUrl}
              tenantName={tenant.name}
              tenantSlug={tenant.slug}
              tableName={qrSubtitle}
              logoUrl={tenant.logoUrl}
            />
          )}
        </TabsContent>

        {/* --- Tab: Assign (persisted per zone/table) --- */}
        <TabsContent value="assign">
          {customizationWall ?? (
            <QRAssignmentPanel
              zones={zones}
              tables={tables}
              designs={designs}
              currentConfig={config}
              currentDesignId={currentDesignId}
              onDesignIdChange={setCurrentDesignId}
              onLoadDesign={hydrate}
              tenantSlug={tenant.slug}
              menuUrl={menuUrl}
              tableTokens={tableTokens}
              tableQrRestricted={tableQrRestricted}
            />
          )}
        </TabsContent>

        {/* --- Tab: Download --- */}
        <TabsContent value="download">
          <div className="space-y-6">
            {/* Format, dimensions & print layout (choose BEFORE printing) */}
            <SectionCard icon={Download01Icon} title={t('formatAndLayout')}>
              <QRExportPanel
                config={config}
                updateField={updateField}
                url={qrUrl}
                tenantName={tenant.name}
                tableName={qrSubtitle}
                logoUrl={tenant.logoUrl}
                onExported={qrReprinted.onSingle}
              />
            </SectionCard>

            {/* Single QR: live preview beside its download actions (less scroll) */}
            <SectionCard icon={QrCode01Icon} title={t('yourQRCode')}>
              <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,300px)_1fr]">
                <div className="mx-auto w-full max-w-xs lg:mx-0">
                  <QRPreview
                    ref={downloadPreviewRef}
                    config={config}
                    url={qrUrl}
                    tenantName={tenant.name}
                    tableName={qrSubtitle}
                    logoUrl={tenant.logoUrl}
                  />
                </div>
                <QRExportBar
                  config={config}
                  previewRef={downloadPreviewRef}
                  tenantSlug={tenant.slug}
                  onExported={qrReprinted.onSingle}
                />
              </div>
            </SectionCard>

            {/* Batch Generation Section (A4 format) */}
            {tables.length > 0 && (
              <SectionCard icon={Download01Icon} title={t('batchGeneration')}>
                <p className="mb-4 text-sm text-app-text-secondary">
                  {t('batchGenerationDesc', { count: tables.length })}{' '}
                  <span className="text-xs text-app-text-muted">{t('formatA4')}</span>
                </p>
                <BatchQRPreview
                  tables={tables}
                  zones={zones}
                  menus={menus}
                  selectedMenuId={selectedMenuId}
                  menuUrl={menuUrl}
                  tenantName={tenant.name}
                  config={config}
                  tableTokens={tableTokens}
                  onExported={qrReprinted.onBatch}
                />
              </SectionCard>
            )}

            {/* Tips - one per template */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-app-bg border border-app-border">
                <h3 className="font-semibold text-app-text mb-1">{t('tipMinimal')}</h3>
                <p className="text-sm text-app-text-secondary">{t('tipMinimalDesc')}</p>
              </div>
              <div className="p-4 rounded-xl bg-app-bg border border-app-border">
                <h3 className="font-semibold text-app-text mb-1">{t('tipCard')}</h3>
                <p className="text-sm text-app-text-secondary">{t('tipCardDesc')}</p>
              </div>
              <div className="p-4 rounded-xl bg-app-bg border border-app-border">
                <h3 className="font-semibold text-app-text mb-1">{t('tipEasel')}</h3>
                <p className="text-sm text-app-text-secondary">{t('tipEaselDesc')}</p>
              </div>
            </div>
          </div>
        </TabsContent>

        {/* Same order as the tabs: always one obvious next action. */}
        <div className="mt-6 flex justify-between gap-2">
          {step > 0 ? (
            <Button variant="outline" className="min-h-11" onClick={() => setStep(step - 1)}>
              {t('previous')}
            </Button>
          ) : (
            <span />
          )}
          {step < STEPS.length - 1 && (
            <Button className="min-h-11" onClick={() => setStep(step + 1)}>
              {t('next')}
            </Button>
          )}
        </div>
      </Tabs>
    </div>
  );
}
