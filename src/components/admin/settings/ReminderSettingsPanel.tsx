'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { FloppyDiskIcon, Loading03Icon, Notification01Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { SettingRow, SettingsGroup } from '@/components/admin/shared/SettingRow';
import { FieldDescription, FieldLabel } from '@/components/ui/field';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { TabsContent } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/use-toast';
import { actionUpdateReminderSettings } from '@/app/actions/reminders';
import {
  REMINDER_RULES,
  type ReminderRule,
  type ReminderSettings,
} from '@/lib/validations/reminders.schema';

interface ReminderSettingsPanelProps {
  initial: ReminderSettings;
  hasOpeningHours: boolean;
}

const READY_CHOICES = [2, 3, 5, 8, 10, 15];
const NOT_STARTED_CHOICES = [3, 5, 8, 10, 15, 20, 30];

export function ReminderSettingsPanel({ initial, hasOpeningHours }: ReminderSettingsPanelProps) {
  const t = useTranslations('settings.reminders');
  const tc = useTranslations('common');
  const { toast } = useToast();
  const [settings, setSettings] = useState<ReminderSettings>(initial);
  const [saved, setSaved] = useState<ReminderSettings>(initial);
  const [pending, startTransition] = useTransition();
  const dirty = JSON.stringify(settings) !== JSON.stringify(saved);

  const setRule = (rule: ReminderRule, on: boolean) =>
    setSettings((s) => ({ ...s, rules: { ...s.rules, [rule]: on } }));

  const save = () =>
    startTransition(async () => {
      const res = await actionUpdateReminderSettings(settings);
      if (res.success) {
        setSaved(settings);
        toast({ title: t('saved') });
      } else {
        toast({ title: t('saveError'), description: res.error, variant: 'destructive' });
      }
    });

  const minutesSelect = (
    id: string,
    value: number,
    choices: number[],
    onChange: (v: number) => void,
  ) => (
    <>
      <FieldLabel htmlFor={id} className="font-normal text-muted-foreground">
        {t('after')}
      </FieldLabel>
      <Select value={String(value)} onValueChange={(v) => onChange(Number(v))}>
        <SelectTrigger id={id} className="w-28">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {choices.map((m) => (
            <SelectItem key={m} value={String(m)}>
              {t('minutes', { count: m })}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </>
  );

  return (
    <TabsContent value="reminders" className="mt-0">
      <SettingsGroup
        icon={Notification01Icon}
        title={t('title')}
        description={t('intro')}
        action={
          <Button type="button" size="sm" onClick={save} disabled={!dirty || pending}>
            {pending ? (
              <HugeiconsIcon
                icon={Loading03Icon}
                strokeWidth={1.5}
                size={16}
                className="animate-spin motion-reduce:animate-none"
              />
            ) : (
              <HugeiconsIcon icon={FloppyDiskIcon} strokeWidth={1.5} size={16} />
            )}
            {pending ? tc('saving') : tc('saveChanges')}
          </Button>
        }
      >
        {REMINDER_RULES.map((rule) => (
          <SettingRow
            key={rule}
            label={t(`rules.${rule}.title`)}
            htmlFor={`rule-${rule}`}
            description={
              <>
                {t(`rules.${rule}.desc`)}
                <span className="mt-0.5 block">{t(`rules.${rule}.who`)}</span>
              </>
            }
            hint={
              rule === 'pre_service_stock' && settings.rules[rule] && !hasOpeningHours ? (
                <FieldDescription className="text-status-warning">
                  {t('needsHours')}
                </FieldDescription>
              ) : undefined
            }
          >
            {rule === 'order_ready_not_served' &&
              settings.rules[rule] &&
              minutesSelect('ready-min', settings.ready_not_served_min, READY_CHOICES, (v) =>
                setSettings((s) => ({ ...s, ready_not_served_min: v })),
              )}
            {rule === 'order_not_started' &&
              settings.rules[rule] &&
              minutesSelect('started-min', settings.not_started_min, NOT_STARTED_CHOICES, (v) =>
                setSettings((s) => ({ ...s, not_started_min: v })),
              )}
            <Switch
              id={`rule-${rule}`}
              checked={settings.rules[rule]}
              onCheckedChange={(on) => setRule(rule, on)}
            />
          </SettingRow>
        ))}
      </SettingsGroup>
    </TabsContent>
  );
}
