'use client';

import { Input } from '@/components/ui/input';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { FieldLabel } from '@/components/ui/field';
import { Switch } from '@/components/ui/switch';
import { TabsContent } from '@/components/ui/tabs';
import { Clock01Icon } from '@hugeicons/core-free-icons';
import { SettingRow, SettingsGroup } from '@/components/admin/shared/SettingRow';
import type { UseFormReturn } from 'react-hook-form';
import type { SettingsFormValues } from '@/hooks/useSettingsData';
import type { OpeningHoursDay, OpeningHoursMap } from '@/types/admin.types';

// --- Types -------------------------------------------------

interface SettingsOpeningHoursProps {
  form: UseFormReturn<SettingsFormValues>;
  t: (key: string) => string;
}

const DAYS: { key: OpeningHoursDay; labelKey: string }[] = [
  { key: 'mon', labelKey: 'dayMon' },
  { key: 'tue', labelKey: 'dayTue' },
  { key: 'wed', labelKey: 'dayWed' },
  { key: 'thu', labelKey: 'dayThu' },
  { key: 'fri', labelKey: 'dayFri' },
  { key: 'sat', labelKey: 'daySat' },
  { key: 'sun', labelKey: 'daySun' },
];

const DEFAULT_OPEN = '09:00';
const DEFAULT_CLOSE = '22:00';

// --- Component ---------------------------------------------

export default function SettingsOpeningHours({ form, t }: SettingsOpeningHoursProps) {
  const hours: OpeningHoursMap = form.watch('openingHours') ?? {};
  // No hours at all = the venue is treated as always open (customer badge too):
  // say so instead of labelling every day "Closed".
  const noHours = Object.keys(hours).length === 0;

  const update = (next: OpeningHoursMap) =>
    form.setValue('openingHours', next, { shouldDirty: true, shouldValidate: true });

  const toggleDay = (day: OpeningHoursDay, open: boolean) => {
    const next: OpeningHoursMap = { ...hours };
    if (open) {
      next[day] = { open: DEFAULT_OPEN, close: DEFAULT_CLOSE };
    } else {
      delete next[day];
    }
    update(next);
  };

  const setTime = (day: OpeningHoursDay, field: 'open' | 'close', value: string) => {
    const slot = hours[day];
    if (!slot) return;
    update({ ...hours, [day]: { ...slot, [field]: value } });
  };

  return (
    <TabsContent value="hours" className="mt-0">
      <SettingsGroup icon={Clock01Icon} title={t('tabHours')} description={t('openingHoursHint')}>
        {noHours && (
          <Alert className="mb-2">
            <AlertDescription>{t('openingHoursAlwaysOpen')}</AlertDescription>
          </Alert>
        )}
        {DAYS.map(({ key, labelKey }) => {
          const slot = hours[key];
          return (
            <SettingRow
              key={key}
              label={
                <span className="flex items-center gap-3">
                  <Switch
                    id={`day-${key}`}
                    checked={!!slot}
                    onCheckedChange={(checked) => toggleDay(key, checked)}
                    aria-label={t(labelKey)}
                  />
                  <FieldLabel htmlFor={`day-${key}`} className="cursor-pointer">
                    {t(labelKey)}
                  </FieldLabel>
                </span>
              }
            >
              {slot ? (
                <>
                  <Input
                    type="time"
                    value={slot.open}
                    onChange={(e) => setTime(key, 'open', e.target.value)}
                    aria-label={`${t(labelKey)} - ${t('openingHoursOpen')}`}
                    className="w-28"
                  />
                  <span className="text-app-text-secondary">-</span>
                  <Input
                    type="time"
                    value={slot.close}
                    onChange={(e) => setTime(key, 'close', e.target.value)}
                    aria-label={`${t(labelKey)} - ${t('openingHoursClose')}`}
                    className="w-28"
                  />
                </>
              ) : (
                <span className="text-sm text-app-text-secondary">
                  {t(noHours ? 'openingHoursNotSet' : 'openingHoursClosed')}
                </span>
              )}
            </SettingRow>
          );
        })}
      </SettingsGroup>
    </TabsContent>
  );
}
