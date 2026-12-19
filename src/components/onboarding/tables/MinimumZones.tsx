'use client';

import { Delete02Icon, PlusSignIcon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { ZoneIssue } from '@/lib/validations/onboarding.schema';

import { CountPicker, Ico } from '../onboarding-ui';
import { MAX_TABLES_PER_ZONE, type ZoneData } from './types';

interface MinimumZonesProps {
  zones: ZoneData[];
  /** Prefixes reellement envoyes en mode rapide (tous automatiques), pour l'apercu. */
  previewPrefixes: string[];
  /** Doublons et prefixes invalides, signales sous le champ de la zone. */
  issues: ZoneIssue[];
  updateZone: (index: number, field: keyof ZoneData, value: string | number) => void;
  addZone: () => void;
  removeZone: (index: number) => void;
}

export function MinimumZones({
  zones,
  previewPrefixes,
  issues,
  updateZone,
  addZone,
  removeZone,
}: MinimumZonesProps) {
  const t = useTranslations('onboarding');
  const total = zones.reduce((sum, z) => sum + z.tableCount, 0);

  return (
    <div className="grid gap-4">
      <div className="overflow-hidden rounded-lg border border-app-border">
        {zones.map((zone, index) => (
          <div key={index} className="border-b border-app-border px-3 py-2 last:border-b-0">
            <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap">
              <Input
                type="text"
                placeholder={t('zoneNamePlaceholder')}
                aria-label={t('zoneName')}
                value={zone.name}
                onChange={(e) => updateZone(index, 'name', e.target.value)}
                aria-invalid={issues.some((i) => i.index === index) || undefined}
                aria-describedby={
                  issues.some((i) => i.index === index) ? `zone-${index}-issue` : undefined
                }
                className="h-9 min-w-0 flex-1 border-transparent bg-transparent shadow-none focus-visible:border-app-border"
              />
              <div className="order-last w-full sm:order-none sm:w-48 sm:shrink-0">
                <CountPicker
                  id={`zone-count-${index}`}
                  value={zone.tableCount}
                  min={1}
                  max={MAX_TABLES_PER_ZONE}
                  unitKey="table"
                  ariaLabel={t('zoneTableCount')}
                  onChange={(v) => updateZone(index, 'tableCount', v)}
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => removeZone(index)}
                disabled={zones.length === 1}
                className="min-h-11 min-w-11 shrink-0 text-app-text-secondary hover:bg-status-error-bg hover:text-status-error"
                aria-label={t('deleteZone')}
              >
                <Ico icon={Delete02Icon} />
              </Button>
            </div>
            {issues
              .filter((i) => i.index === index)
              .slice(0, 1)
              .map((issue) => (
                <p
                  key={issue.code}
                  id={`zone-${index}-issue`}
                  className="px-3 pb-1 text-xs text-status-error"
                >
                  {t(`zoneFieldIssue.${issue.code}`)}
                </p>
              ))}
          </div>
        ))}
        <div className="flex items-center justify-between gap-3 bg-app-elevated/50 px-3 py-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={addZone}
            disabled={zones.length >= 20}
          >
            <Ico icon={PlusSignIcon} />
            {t('addZone')}
          </Button>
          <span className="text-xs tabular-nums text-app-text-secondary">
            {t('tablesTotal', { count: total })}
          </span>
        </div>
      </div>

      {/* Preview */}
      {zones.some((z) => z.name && z.tableCount > 0) && (
        <div className="rounded-lg border border-app-border bg-app-elevated/40 p-4">
          <p className="mb-3 text-xs font-semibold text-app-text-secondary">{t('tipPrefix')}</p>
          <div className="flex flex-wrap gap-2">
            {zones
              .map((zone, index) => ({ zone, prefix: previewPrefixes[index] ?? zone.prefix }))
              .filter(({ zone }) => zone.name)
              .map(({ zone, prefix }) => {
                const count = Math.min(zone.tableCount, 6);
                return Array.from({ length: count }, (_, i) => (
                  <span
                    key={`${prefix}-${i}`}
                    className="rounded-lg border border-app-border bg-app-card px-2.5 py-1 font-mono text-xs text-app-text-secondary"
                  >
                    {prefix}-{i + 1}
                  </span>
                ));
              })}
            {zones.some((z) => z.tableCount > 6) && (
              <span className="inline-flex items-center px-2.5 py-1 text-xs text-app-text-secondary">
                ...
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
