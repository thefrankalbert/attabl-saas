'use client';

import { useState, useMemo, useRef, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useQRDesignConfig } from '@/hooks/useQRDesignConfig';
import { useMarkQrReprinted } from '@/hooks/useMarkQrReprinted';
import { QRCustomizerLayout } from '@/components/qr/QRCustomizerLayout';
import { QRPreview } from '@/components/qr/QRPreview';
import { QRExportBar } from '@/components/qr/QRExportBar';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  BookOpen01Icon,
  Download01Icon,
  InformationCircleIcon,
  Layers01Icon,
  Location01Icon,
  QrCode01Icon,
  Table02Icon,
} from '@hugeicons/core-free-icons';
import { buildQRUrl } from '@/lib/qr/build-qr-url';
import { groupTablesByZone } from '@/lib/qr/group-tables';
import { BatchQRPreview, type QRMenu } from '@/components/qr/BatchQRPreview';
import { QRAssignmentPanel, type QRDesignSummary } from '@/components/admin/qr/QRAssignmentPanel';
import { QRExportPanel } from '@/components/qr/QRExportPanel';
import { QRGuideDialog } from '@/components/qr/QRGuideDialog';
import { TableQrSecurity } from '@/components/qr/TableQrSecurity';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import { Badge } from '@/components/ui/badge';
import type { Table, Zone } from '@/types/admin.types';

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
    <div className="flex flex-col h-full">
      {/* Title kept for screen readers only - the nav + tabs already say where
          you are, so we don't repeat a heading + subtitle on screen. */}
      <h1 className="sr-only">{t('title')}</h1>

      {/* --- Tabs Navigation --- */}
      <Tabs defaultValue="choose" className="flex flex-col flex-1 min-h-0">
        {/* Phone: the four tabs share a full-width line (smaller text) and the
            Guide button wraps below; next to it they were cut mid-word. */}
        <div className="flex flex-wrap sm:flex-nowrap items-center justify-end gap-2">
          <TabsList className="w-full sm:w-auto sm:flex-1 min-w-0 justify-start overflow-x-auto scrollbar-hide">
            <TabsTrigger
              value="choose"
              className="flex-1 sm:flex-none px-1.5 sm:px-3 text-xs sm:text-sm"
            >
              {t('tabChoose')}
            </TabsTrigger>
            <TabsTrigger
              value="customize"
              className="flex-1 sm:flex-none px-1.5 sm:px-3 text-xs sm:text-sm"
            >
              {t('tabCustomize')}
            </TabsTrigger>
            <TabsTrigger
              value="assign"
              className="flex-1 sm:flex-none px-1.5 sm:px-3 text-xs sm:text-sm"
            >
              {t('tabAssign')}
            </TabsTrigger>
            <TabsTrigger
              value="download"
              className="flex-1 sm:flex-none px-1.5 sm:px-3 text-xs sm:text-sm"
            >
              {t('tabDownload')}
            </TabsTrigger>
          </TabsList>
          <QRGuideDialog tenantSlug={tenant.slug} />
        </div>

        {/* --- Tab: Choose --- */}
        <TabsContent value="choose" className="flex-1 overflow-auto">
          <div>
            {/* Info Banner */}
            <div className="mb-6 p-4 rounded-xl bg-app-bg border border-app-border flex items-start gap-3">
              <HugeiconsIcon
                size={20}
                icon={InformationCircleIcon}
                strokeWidth={1.5}
                className="text-app-text-muted flex-shrink-0 mt-0.5"
              />
              <div>
                <p className="text-sm text-app-text-secondary">
                  <strong>{t('menuUrl')} :</strong>{' '}
                  <a
                    href={menuUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline hover:no-underline"
                  >
                    {menuUrl}
                  </a>
                </p>
                <p className="text-xs text-app-text-muted mt-1">{t('qrRedirectInfo')}</p>
              </div>
            </div>

            {/* Table & Menu Selectors */}
            {(tables.length > 0 || menus.length > 0) && (
              <SectionCard icon={Layers01Icon} title={t('selectTableMenu')}>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Table Selector */}
                  {tables.length > 0 && (
                    <div>
                      <Label
                        htmlFor="qr-table-select"
                        className="flex items-center gap-1.5 text-xs font-medium text-app-text-secondary mb-1.5"
                      >
                        <HugeiconsIcon size={14} icon={Table02Icon} strokeWidth={1.5} />
                        {t('table')}
                      </Label>
                      <Select
                        value={selectedTableId || '__none__'}
                        onValueChange={(val) => setSelectedTableId(val === '__none__' ? '' : val)}
                      >
                        <SelectTrigger id="qr-table-select" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">{t('noTable')}</SelectItem>
                          {tablesByZone.map(({ zone, tables: zoneTables }) => (
                            <SelectGroup key={zone.id}>
                              <SelectLabel>{zone.name}</SelectLabel>
                              {zoneTables.map((table) => (
                                <SelectItem key={table.id} value={table.id}>
                                  {table.display_name}
                                  {table.capacity > 0
                                    ? ` (${t('seats', { count: table.capacity })})`
                                    : ''}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {/* Menu Selector */}
                  {menus.length > 0 && (
                    <div>
                      <Label
                        htmlFor="qr-menu-select"
                        className="flex items-center gap-1.5 text-xs font-medium text-app-text-secondary mb-1.5"
                      >
                        <HugeiconsIcon size={14} icon={BookOpen01Icon} strokeWidth={1.5} />
                        {t('menuLabel')}
                      </Label>
                      <Select
                        value={selectedMenuId || '__all__'}
                        onValueChange={(val) => setSelectedMenuId(val === '__all__' ? '' : val)}
                      >
                        <SelectTrigger id="qr-menu-select" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__all__">{t('allMenus')}</SelectItem>
                          {menus.map((menu) => (
                            <SelectItem key={menu.id} value={menu.id}>
                              {menu.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>

                <TableQrSecurity
                  tenantId={tenantId}
                  tableId={selectedTable?.id}
                  signingReady={signingReady}
                />
                {tableQrRestricted && (
                  <p className="mt-3 text-xs text-app-text-secondary">{t('tableQrManagersOnly')}</p>
                )}

                {/* Dynamic URL Preview */}
                {(selectedTable || selectedMenu) && (
                  <div className="mt-3 p-2.5 bg-app-bg rounded-xl">
                    <p className="text-xs text-app-text-secondary font-mono break-all">{qrUrl}</p>
                  </div>
                )}
              </SectionCard>
            )}

            {/* Selection Summary */}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-app-text-secondary">
                {t('selectionSummary')}
              </h3>
              <Badge variant="outline" className="gap-1">
                <HugeiconsIcon size={14} icon={Table02Icon} strokeWidth={1.5} />
                {selectedTable ? selectedTable.display_name : t('noTableSelected')}
              </Badge>
              <Badge variant="outline" className="gap-1">
                <HugeiconsIcon size={14} icon={BookOpen01Icon} strokeWidth={1.5} />
                {selectedMenu ? selectedMenu.name : t('allMenus')}
              </Badge>
            </div>
          </div>
        </TabsContent>

        {/* --- Tab: Customize --- */}
        <TabsContent value="customize" className="flex-1 overflow-auto">
          {customizationWall ?? (
            <div className="bg-app-card rounded-xl border border-app-border p-6">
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
            </div>
          )}
        </TabsContent>

        {/* --- Tab: Assign (persisted per zone/table) --- */}
        <TabsContent value="assign" className="flex-1 overflow-auto">
          {customizationWall ?? (
            <>
              <div className="mb-4 p-4 rounded-xl bg-app-bg border border-app-border flex items-start gap-3">
                <HugeiconsIcon
                  size={20}
                  icon={Location01Icon}
                  strokeWidth={1.5}
                  className="text-app-text-muted flex-shrink-0 mt-0.5"
                />
                <p className="text-sm text-app-text-secondary">{t('assignIntro')}</p>
              </div>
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
            </>
          )}
        </TabsContent>

        {/* --- Tab: Download --- */}
        <TabsContent value="download" className="flex-1 overflow-auto">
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
      </Tabs>
    </div>
  );
}
