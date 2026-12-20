'use client';

import { Delete02Icon, PlusSignIcon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardFooter } from '@/components/ui/card';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { ZoneIssue } from '@/lib/validations/onboarding.schema';

import { CountPicker, Ico } from '../onboarding-ui';
import { capacityOptions, MAX_TABLES_PER_ZONE, type ZoneData } from './types';

interface CompleteZonesProps {
  zones: ZoneData[];
  /** Doublons et prefixes invalides, signales sous le champ de la zone. */
  issues: ZoneIssue[];
  updateZone: (index: number, field: keyof ZoneData, value: string | number) => void;
  addZone: () => void;
  removeZone: (index: number) => void;
}

export function CompleteZones({
  zones,
  issues,
  updateZone,
  addZone,
  removeZone,
}: CompleteZonesProps) {
  const issueOf = (index: number, field: ZoneIssue['field']) =>
    issues.find((i) => i.index === index && i.field === field);
  const t = useTranslations('onboarding');
  const total = zones.reduce((sum, z) => sum + z.tableCount, 0);

  return (
    <Card className="overflow-hidden">
      {zones.map((zone, index) => (
        <div key={index} className="border-b border-app-border p-3 last:border-b-0">
          {/* Zone header */}
          <div className="mb-2 flex items-center justify-between">
            {/* Contraste AA (text-app-text-muted donnait 2,29:1). */}
            <span className="text-xs font-semibold uppercase tracking-wider text-app-text-secondary">
              {t('zoneNumber', { number: index + 1 })}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => removeZone(index)}
              disabled={zones.length === 1}
              className="min-h-11 min-w-11 text-app-text-secondary hover:bg-status-error-bg hover:text-status-error"
              aria-label={t('deleteZone')}
            >
              <Ico icon={Delete02Icon} />
            </Button>
          </div>

          {/* Zone fields. Une colonne sur telephone: l'exemple du nom n'est plus coupe a 375 px. */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field className="gap-1.5">
              <FieldLabel htmlFor={`zone-name-${index}`}>{t('zoneName')}</FieldLabel>
              <Input
                id={`zone-name-${index}`}
                type="text"
                placeholder={t('zoneNamePlaceholder')}
                value={zone.name}
                onChange={(e) => updateZone(index, 'name', e.target.value)}
                aria-invalid={issueOf(index, 'name') ? true : undefined}
                aria-describedby={issueOf(index, 'name') ? `zone-${index}-name-issue` : undefined}
              />
              {issueOf(index, 'name') && (
                <FieldError id={`zone-${index}-name-issue`} className="text-xs">
                  {t(`zoneFieldIssue.${issueOf(index, 'name')?.code}`)}
                </FieldError>
              )}
            </Field>
            <Field className="gap-1.5">
              <FieldLabel htmlFor={`zone-prefix-${index}`}>{t('zonePrefix')}</FieldLabel>
              <Input
                id={`zone-prefix-${index}`}
                type="text"
                placeholder="TER"
                maxLength={5}
                value={zone.prefix}
                onChange={(e) => updateZone(index, 'prefix', e.target.value)}
                aria-invalid={issueOf(index, 'prefix') ? true : undefined}
                aria-describedby={
                  issueOf(index, 'prefix') ? `zone-${index}-prefix-issue` : undefined
                }
                className="font-mono uppercase"
              />
              {issueOf(index, 'prefix') && (
                <FieldError id={`zone-${index}-prefix-issue`} className="text-xs">
                  {t(`zoneFieldIssue.${issueOf(index, 'prefix')?.code}`)}
                </FieldError>
              )}
            </Field>
            <Field className="gap-1.5">
              <FieldLabel htmlFor={`zone-table-count-${index}`}>{t('zoneTableCount')}</FieldLabel>
              <CountPicker
                id={`zone-table-count-${index}`}
                value={zone.tableCount}
                min={1}
                max={MAX_TABLES_PER_ZONE}
                unitKey="table"
                onChange={(v) => updateZone(index, 'tableCount', v)}
              />
            </Field>
            <Field className="gap-1.5">
              <FieldLabel htmlFor={`zone-capacity-${index}`}>{t('zoneCapacity')}</FieldLabel>
              <Select
                value={String(zone.defaultCapacity ?? 2)}
                onValueChange={(val) => updateZone(index, 'defaultCapacity', val)}
              >
                <SelectTrigger id={`zone-capacity-${index}`} className="min-h-11 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {capacityOptions.map((cap) => (
                    <SelectItem key={cap} value={String(cap)}>
                      {t('seatsPerTable', { count: cap })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          {/* Inline preview for this zone */}
          {zone.name && zone.prefix && zone.tableCount > 0 && (
            <p className="mt-3 text-xs tabular-nums text-app-text-secondary">
              {t('tableRange', { prefix: zone.prefix, count: zone.tableCount })}
            </p>
          )}
        </div>
      ))}
      <CardFooter className="justify-between gap-3 bg-muted/50 px-3 py-2">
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
      </CardFooter>
    </Card>
  );
}
