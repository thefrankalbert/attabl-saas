'use client';

import { useTranslations } from 'next-intl';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from '@/components/ui/field';
import { Switch } from '@/components/ui/switch';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { TabsContent } from '@/components/ui/tabs';
import type { UseFormReturn } from 'react-hook-form';
import type { SettingsFormValues } from '@/hooks/useSettingsData';
import RoleGuard from '@/components/admin/RoleGuard';
import SettingsDataReset from './SettingsDataReset';
import DeleteAccountSection from './DeleteAccountSection';
import SecurityAccountSection from './SecurityAccountSection';
import { SettingRow, SettingsGroup } from '@/components/admin/shared/SettingRow';
import { Alert02Icon, LockIcon, QrCode01Icon } from '@hugeicons/core-free-icons';

// --- Types -------------------------------------------------

interface SettingsSecurityProps {
  form: UseFormReturn<SettingsFormValues>;
  t: (key: string) => string;
  tenantSlug: string;
  tenantName: string;
}

/** Delays offered for the automatic lock, in minutes (the schema allows 5 to 120). */
const LOCK_DELAYS = [5, 10, 15, 30, 60, 120];
const DEFAULT_LOCK_DELAY = 30;

// --- Component ---------------------------------------------

export default function SettingsSecurity({
  form,
  t,
  tenantSlug,
  tenantName,
}: SettingsSecurityProps) {
  const tSettings = useTranslations('settings');
  const { watch, setValue } = form;

  const idleMinutes = watch('idleTimeoutMinutes');
  const lockMode = watch('screenLockMode') ?? 'overlay';
  const lockEnabled = idleMinutes !== null && idleMinutes !== undefined;

  // A delay saved before the list existed (e.g. 25) stays selectable.
  const delays =
    lockEnabled && !LOCK_DELAYS.includes(idleMinutes)
      ? [...LOCK_DELAYS, idleMinutes].sort((a, b) => a - b)
      : LOCK_DELAYS;

  return (
    <TabsContent value="security" className="mt-0">
      <div className="space-y-4">
        <SettingsGroup
          icon={LockIcon}
          title={t('securityLockTitle')}
          description={t('securityLockDesc')}
        >
          <SettingRow inline label={t('enableAutoLock')} description={t('screenLockedAfterIdle')}>
            <Switch
              aria-label={t('enableAutoLock')}
              checked={lockEnabled}
              onCheckedChange={(on) =>
                setValue('idleTimeoutMinutes', on ? DEFAULT_LOCK_DELAY : null)
              }
            />
          </SettingRow>

          {lockEnabled && (
            <>
              <SettingRow wide label={t('lockAfterLabel')}>
                <Select
                  value={String(idleMinutes)}
                  onValueChange={(v) => setValue('idleTimeoutMinutes', Number(v))}
                >
                  <SelectTrigger aria-label={t('lockAfterLabel')} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {delays.map((m) => (
                      <SelectItem key={m} value={String(m)}>
                        {tSettings('lockMinutes', { count: m })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </SettingRow>

              <FieldSet className="gap-0 py-3 last:pb-1">
                <FieldLegend variant="label">{t('unlockLabel')}</FieldLegend>
                <RadioGroup
                  value={lockMode}
                  onValueChange={(v) => setValue('screenLockMode', v as 'overlay' | 'password')}
                  className="grid gap-3 sm:grid-cols-2"
                >
                  {(
                    [
                      ['password', 'unlockPassword', 'unlockPasswordDesc'],
                      ['overlay', 'unlockTouch', 'unlockTouchDesc'],
                    ] as const
                  ).map(([value, title, desc]) => (
                    <FieldLabel key={value} htmlFor={`unlock-${value}`} className="cursor-pointer">
                      <Field orientation="horizontal">
                        <FieldContent>
                          <FieldTitle>{t(title)}</FieldTitle>
                          <FieldDescription>{t(desc)}</FieldDescription>
                        </FieldContent>
                        <RadioGroupItem id={`unlock-${value}`} value={value} />
                      </Field>
                    </FieldLabel>
                  ))}
                </RadioGroup>
              </FieldSet>
            </>
          )}
        </SettingsGroup>

        {/* D5: une commande QR attend qu'un serveur la valide avant la cuisine */}
        <SettingsGroup
          icon={QrCode01Icon}
          title={t('qrValidationTitle')}
          description={t('qrValidationDesc')}
        >
          <SettingRow
            inline
            label={t('qrValidationToggle')}
            description={t('qrValidationToggleDesc')}
          >
            <Switch
              aria-label={t('qrValidationToggle')}
              checked={watch('qrOrdersRequireValidation') === true}
              onCheckedChange={(on) =>
                setValue('qrOrdersRequireValidation', on, { shouldDirty: true })
              }
            />
          </SettingRow>
          {/* S2: une commande sans table (a emporter) attend un serveur par defaut */}
          <SettingRow
            inline
            label={t('takeawayDirectToggle')}
            description={t('takeawayDirectToggleDesc')}
          >
            <Switch
              aria-label={t('takeawayDirectToggle')}
              checked={watch('takeawayOrdersDirectToKitchen') === true}
              onCheckedChange={(on) =>
                setValue('takeawayOrdersDirectToKitchen', on, { shouldDirty: true })
              }
            />
          </SettingRow>
        </SettingsGroup>

        <SecurityAccountSection />

        {/* Owner only: reset data, close the restaurant */}
        <RoleGuard ownerOnly fallback={null}>
          <SettingsGroup
            icon={Alert02Icon}
            title={t('dangerZone')}
            description={t('dangerZoneDescription')}
          >
            <SettingsDataReset tenantSlug={tenantSlug} />
          </SettingsGroup>
          <DeleteAccountSection variant="owner" restaurantName={tenantName} headingLevel="h2" />
        </RoleGuard>
      </div>
    </TabsContent>
  );
}
