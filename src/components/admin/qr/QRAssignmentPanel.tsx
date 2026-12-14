'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { HugeiconsIcon } from '@hugeicons/react';
import Link from 'next/link';
import {
  FloppyDiskIcon,
  Layers01Icon,
  QrCode01Icon,
  StarIcon,
  Table02Icon,
} from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { IconTile } from '@/components/admin/dashboard/IconTile';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import { StyledQR } from '@/components/qr/StyledQR';
import { buildQRUrl } from '@/lib/qr/build-qr-url';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Row } from '@/components/shared/FieldRow';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { actionSaveQrDesign, actionAssignQrDesign } from '@/app/actions/qr-design';
import { usePermissions } from '@/hooks/usePermissions';
import type { Table, Zone } from '@/types/admin.types';
import { groupTablesByZone } from '@/lib/qr/group-tables';
import type { QRDesignConfig } from '@/types/qr-design.types';
import { qrDesignConfigSchema } from '@/lib/validations/qr-design.schema';

export interface QRDesignSummary {
  id: string;
  name: string;
  is_default: boolean;
  config: QRDesignConfig;
}

interface QRAssignmentPanelProps {
  zones: Zone[];
  tables: Table[];
  designs: QRDesignSummary[];
  currentConfig: QRDesignConfig;
  /** Id of the design currently loaded in the editor (null = new/unsaved). */
  currentDesignId: string | null;
  onDesignIdChange: (id: string | null) => void;
  /** Load a saved design's config into the live editor. */
  onLoadDesign: (config: QRDesignConfig) => void;
  tenantSlug: string;
  /** URL de la carte du restaurant: base du QR de chaque table. */
  menuUrl: string;
  /** Jeton signe du QR de chaque table (calcule cote serveur). */
  tableTokens: Record<string, string>;
  /** Le lecteur ne gere pas les QR codes: aucun QR de table ne lui est envoye. */
  tableQrRestricted?: boolean;
}

const INHERIT = '__inherit__';

export function QRAssignmentPanel({
  zones,
  tables,
  designs,
  currentConfig,
  currentDesignId,
  onDesignIdChange,
  onLoadDesign,
  tenantSlug,
  menuUrl,
  tableTokens,
  tableQrRestricted = false,
}: QRAssignmentPanelProps) {
  const t = useTranslations('qrCodes');
  // Enregistrer et assigner un design = `settings.edit` cote serveur. Sans ce
  // droit, le panneau reste consultable (charger un design pour imprimer).
  const canEdit = usePermissions().can('settings.edit');
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [saveOpen, setSaveOpen] = useState(false);
  const [designName, setDesignName] = useState('');
  const [makeDefault, setMakeDefault] = useState(designs.length === 0);

  const hasDefault = designs.some((d) => d.is_default);

  const tablesByZone = useMemo(() => {
    return groupTablesByZone(zones, tables);
  }, [zones, tables]);

  function resolveDesignName(id: string | null | undefined): string | null {
    if (!id) return null;
    return designs.find((d) => d.id === id)?.name ?? null;
  }

  function loadDesign(design: QRDesignSummary) {
    const parsed = qrDesignConfigSchema.safeParse(design.config);
    if (!parsed.success) {
      toast.error(t('designLoadError'));
      return;
    }
    onLoadDesign(parsed.data);
    onDesignIdChange(design.id);
    toast.success(t('designLoaded', { name: design.name }));
  }

  function saveCurrentDesign() {
    const name = designName.trim();
    if (!name) return;
    startTransition(async () => {
      const res = await actionSaveQrDesign({
        // Pass the loaded id so re-saving updates in place instead of duplicating.
        id: currentDesignId ?? undefined,
        name,
        config: currentConfig,
        isDefault: makeDefault,
      });
      if (res.success) {
        toast.success(t('designSaved', { name }));
        if (res.data?.id) onDesignIdChange(res.data.id);
        setSaveOpen(false);
        setDesignName('');
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  }

  function assign(target: 'zone' | 'table', targetId: string, value: string) {
    const designId = value === INHERIT ? null : value;
    startTransition(async () => {
      const res = await actionAssignQrDesign({ target, targetId, designId });
      if (res.success) {
        toast.success(t('assignmentSaved'));
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  }

  const saveDialog = canEdit ? (
    <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-2">
          <HugeiconsIcon size={16} icon={FloppyDiskIcon} strokeWidth={1.5} />
          {t('saveCurrentDesign')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('saveCurrentDesign')}</DialogTitle>
          <DialogDescription>{t('saveDesignDesc')}</DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Row label={t('designName')} htmlFor="qr-design-name">
            <Input
              id="qr-design-name"
              value={designName}
              onChange={(e) => setDesignName(e.target.value)}
              placeholder={t('designNamePlaceholder')}
              maxLength={80}
            />
          </Row>
          <Field orientation="horizontal">
            <FieldLabel htmlFor="qr-design-default" className="cursor-pointer">
              {t('setAsDefault')}
            </FieldLabel>
            <Switch id="qr-design-default" checked={makeDefault} onCheckedChange={setMakeDefault} />
          </Field>
        </FieldGroup>
        <DialogFooter>
          <Button
            onClick={saveCurrentDesign}
            disabled={isPending || designName.trim().length === 0}
          >
            {t('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ) : undefined;

  return (
    <div className="space-y-6">
      {/* Saved designs + save-current */}
      <SectionCard icon={Layers01Icon} title={t('savedDesigns')} action={saveDialog}>
        {designs.length === 0 ? (
          <AdminEmptyState compact icon={Layers01Icon} title={t('noSavedDesigns')} />
        ) : (
          <ul className="flex flex-wrap gap-2">
            {designs.map((d) => (
              <li key={d.id}>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => loadDesign(d)}
                  aria-pressed={currentDesignId === d.id}
                  className={cn(
                    'h-auto gap-1.5 px-3 py-1.5 text-sm font-normal',
                    currentDesignId === d.id && 'ring-2 ring-primary',
                  )}
                >
                  {d.name}
                  {d.is_default && (
                    <Badge variant="secondary" className="gap-1">
                      <HugeiconsIcon size={12} icon={StarIcon} strokeWidth={1.5} />
                      {t('default')}
                    </Badge>
                  )}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      {/* Per zone / per table assignment: one card per table */}
      <SectionCard icon={Table02Icon} title={t('assignByZoneTable')}>
        <p className="mb-4 text-xs text-app-text-muted">{t('assignHint')}</p>

        {tablesByZone.length === 0 ? (
          <AdminEmptyState
            compact
            icon={Table02Icon}
            title={t('noZonesTables')}
            action={
              canEdit ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={`/sites/${tenantSlug}/admin/settings/tables`}>
                    {t('manageTables')}
                  </Link>
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-6">
            {tablesByZone.map(({ zone, tables: zoneTables }) => {
              const zoneDesign = resolveDesignName(zone.qr_design_id);
              return (
                <div key={zone.id} className="space-y-3">
                  {/* Zone header row */}
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                    <span className="flex-1 text-sm font-semibold text-app-text">{zone.name}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-app-text-muted">{t('zoneDesign')}</span>
                      <Select
                        value={zone.qr_design_id ?? INHERIT}
                        onValueChange={(v) => assign('zone', zone.id, v)}
                        disabled={!canEdit || isPending || designs.length === 0}
                      >
                        <SelectTrigger
                          className="h-9 w-44"
                          aria-label={t('assignZoneLabel', { name: zone.name })}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={INHERIT}>{t('useDefault')}</SelectItem>
                          {designs.map((d) => (
                            <SelectItem key={d.id} value={d.id}>
                              {d.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {/* Table cards */}
                  <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {zoneTables.map((table) => {
                      const specific = resolveDesignName(table.qr_design_id);
                      const resolvedLabel = specific
                        ? t('badgeSpecific')
                        : zoneDesign
                          ? t('badgeInheritZone')
                          : hasDefault
                            ? t('badgeDefault')
                            : t('badgeNone');
                      const token = tableTokens[table.id];
                      const showQr = !tableQrRestricted && !!token;
                      return (
                        <li key={table.id}>
                          <Card className="flex h-full min-w-0 flex-col gap-3 p-4">
                            <div className="flex items-start gap-3">
                              {showQr ? (
                                <div
                                  className="shrink-0 rounded-lg border border-app-border p-1"
                                  style={{ backgroundColor: currentConfig.qrBgColor }}
                                >
                                  <StyledQR
                                    value={buildQRUrl(
                                      menuUrl,
                                      table.table_number || undefined,
                                      undefined,
                                      token,
                                    )}
                                    size={64}
                                    fgColor={currentConfig.qrFgColor}
                                    bgColor={currentConfig.qrBgColor}
                                    dotStyle={currentConfig.qrDotStyle}
                                    cornerStyle={currentConfig.qrCornerStyle}
                                    errorCorrection={currentConfig.errorCorrection}
                                    margin={0}
                                  />
                                </div>
                              ) : (
                                <IconTile icon={QrCode01Icon} />
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="break-words text-sm font-semibold text-app-text">
                                  {table.display_name}
                                </p>
                                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                  <Badge variant="outline">{zone.name}</Badge>
                                  <Badge variant="muted">{resolvedLabel}</Badge>
                                </div>
                              </div>
                            </div>
                            <Select
                              value={table.qr_design_id ?? INHERIT}
                              onValueChange={(v) => assign('table', table.id, v)}
                              disabled={!canEdit || isPending || designs.length === 0}
                            >
                              <SelectTrigger
                                className="mt-auto h-9 w-full"
                                aria-label={t('assignTableLabel', { name: table.display_name })}
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value={INHERIT}>{t('inheritZone')}</SelectItem>
                                {designs.map((d) => (
                                  <SelectItem key={d.id} value={d.id}>
                                    {d.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </Card>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>
    </div>
  );
}
