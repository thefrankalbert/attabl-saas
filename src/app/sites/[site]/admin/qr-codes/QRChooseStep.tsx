'use client';

import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  BookOpen01Icon,
  InformationCircleIcon,
  Layers01Icon,
  Table02Icon,
} from '@hugeicons/core-free-icons';
import { QRPreview } from '@/components/qr/QRPreview';
import { TableQrSecurity } from '@/components/qr/TableQrSecurity';
import type { QRMenu } from '@/components/qr/BatchQRPreview';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import { Badge } from '@/components/ui/badge';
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
import type { groupTablesByZone } from '@/lib/qr/group-tables';
import type { Table } from '@/types/admin.types';
import type { QRDesignConfig } from '@/types/qr-design.types';

interface QRChooseStepProps {
  tenant: { name: string; logoUrl?: string };
  menuUrl: string;
  tables: Table[];
  menus: QRMenu[];
  tablesByZone: ReturnType<typeof groupTablesByZone>;
  selectedTable?: Table;
  selectedMenu?: QRMenu;
  selectedTableId: string;
  selectedMenuId: string;
  onTableChange: (id: string) => void;
  onMenuChange: (id: string) => void;
  qrUrl: string;
  qrSubtitle?: string;
  config: QRDesignConfig;
  tenantId: string;
  signingReady: boolean;
  tableQrRestricted: boolean;
}

/** Step 1: pick the table and the menu, the QR they produce is shown beside. */
export function QRChooseStep({
  tenant,
  menuUrl,
  tables,
  menus,
  tablesByZone,
  selectedTable,
  selectedMenu,
  selectedTableId,
  selectedMenuId,
  onTableChange,
  onMenuChange,
  qrUrl,
  qrSubtitle,
  config,
  tenantId,
  signingReady,
  tableQrRestricted,
}: QRChooseStepProps) {
  const t = useTranslations('qrCodes');

  return (
    <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="min-w-0">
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
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2 gap-4">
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
                    onValueChange={(val) => onTableChange(val === '__none__' ? '' : val)}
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
                    onValueChange={(val) => onMenuChange(val === '__all__' ? '' : val)}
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
      <QRPreview
        config={config}
        url={qrUrl}
        tenantName={tenant.name}
        tableName={qrSubtitle}
        logoUrl={tenant.logoUrl}
      />
    </div>
  );
}
