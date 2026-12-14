'use client';

import { FieldDescription, FieldError } from '@/components/ui/field';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { SettingRow, SettingsGroup } from '@/components/admin/shared/SettingRow';
import { Coins01Icon, Invoice01Icon, ServingFoodIcon } from '@hugeicons/core-free-icons';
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
import type { CurrencyCode } from '@/types/admin.types';
import { PaymentMethodsSettings } from '@/components/admin/settings/PaymentMethodsSettings';
import { ExportDataSettings } from '@/components/admin/settings/ExportDataSettings';
import { usePermissions } from '@/hooks/usePermissions';

// --- Types -------------------------------------------------

interface SettingsBillingProps {
  form: UseFormReturn<SettingsFormValues>;
  t: (key: string) => string;
  initialPaymentMethods: string[];
  /** D7: des commandes existent, la base refuse tout changement de devise. */
  currencyLocked: boolean;
}

const ALL_CURRENCIES: { code: CurrencyCode; labelKey: string }[] = [
  { code: 'XAF', labelKey: 'currencyXAF' },
  { code: 'XOF', labelKey: 'currencyXOF' },
  { code: 'EUR', labelKey: 'currencyEUR' },
  { code: 'USD', labelKey: 'currencyUSD' },
];

/** Heures proposees pour le debut de la journee de service (0 a 23). */
const SERVICE_DAY_HOURS = Array.from({ length: 24 }, (_, hour) => hour);

// --- Component ---------------------------------------------

export default function SettingsBilling({
  form,
  t,
  initialPaymentMethods,
  currencyLocked,
}: SettingsBillingProps) {
  const {
    register,
    watch,
    setValue,
    formState: { errors },
  } = form;
  // Changer la journee de service deplace ce que la caisse lit : il faut aussi
  // les rapports d'argent (l'action et la base refusent de leur cote).
  const canSetServiceDay = usePermissions().can('reports.money');

  const watchEnableTax = watch('enableTax');
  const watchEnableServiceCharge = watch('enableServiceCharge');
  const watchCurrency = watch('currency') || 'XAF';
  const watchSupportedCurrencies = watch('supportedCurrencies') || [watchCurrency];

  const handleSupportedCurrencyToggle = (code: CurrencyCode) => {
    if (code === watchCurrency) return; // Base currency cannot be removed
    const current = watchSupportedCurrencies as CurrencyCode[];
    const next = current.includes(code) ? current.filter((c) => c !== code) : [...current, code];
    setValue('supportedCurrencies', next, { shouldDirty: true });
  };

  // La monnaie de base est toujours cochee, meme si la liste enregistree est plus ancienne.
  const shownCurrencies: string[] = ALL_CURRENCIES.map(({ code }) => code).filter(
    (code) => code === watchCurrency || (watchSupportedCurrencies as string[]).includes(code),
  );
  const watchEnableCoupons = watch('enableCoupons');
  const watchBarDisplay = watch('barDisplayEnabled');
  const setFlag = (
    field: 'enableTax' | 'enableServiceCharge' | 'enableCoupons' | 'barDisplayEnabled',
    on: boolean,
  ) => setValue(field, on, { shouldDirty: true });

  /** Taux en pourcentage: champ court avec son signe %. */
  const rateField = (
    id: 'taxRate' | 'serviceChargeRate',
    labelKey: string,
    error: string | undefined,
  ) => (
    <SettingRow
      label={t(labelKey)}
      htmlFor={id}
      hint={error ? <FieldError>{error}</FieldError> : undefined}
    >
      <InputGroup className="w-28">
        <InputGroupInput
          id={id}
          type="number"
          min={0}
          max={100}
          step={0.1}
          {...register(id, { valueAsNumber: true })}
        />
        <InputGroupAddon align="inline-end">%</InputGroupAddon>
      </InputGroup>
    </SettingRow>
  );

  return (
    <TabsContent value="billing" className="mt-0">
      <div className="space-y-4">
        <SettingsGroup icon={Coins01Icon} title={t('currenciesGroupTitle')}>
          <SettingRow
            wide
            label={t('currency')}
            htmlFor="currency"
            description={currencyLocked ? t('currencyLocked') : t('currencyUsedForPriceDisplay')}
          >
            <Select
              value={watchCurrency}
              disabled={currencyLocked}
              onValueChange={(val) => {
                const next = val as CurrencyCode;
                setValue('currency', next, { shouldDirty: true });
                // Keep the base currency in the supported set (the convive switcher
                // and default display currency rely on it being present).
                const current = (watchSupportedCurrencies as CurrencyCode[]) ?? [];
                if (!current.includes(next)) {
                  setValue('supportedCurrencies', [...current, next], { shouldDirty: true });
                }
              }}
            >
              <SelectTrigger id="currency" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ALL_CURRENCIES.map(({ code, labelKey }) => (
                  <SelectItem key={code} value={code}>
                    {t(labelKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingRow>
          <SettingRow label={t('supportedCurrencies')} description={t('supportedCurrenciesDesc')}>
            {/* La monnaie de base reste toujours acceptee (voir le Select ci-dessus), meme si une
                liste enregistree est plus ancienne que la base actuelle: elle s'affiche cochee. */}
            <ToggleGroup
              type="multiple"
              variant="outline"
              size="sm"
              aria-label={t('supportedCurrencies')}
              value={shownCurrencies}
              onValueChange={(next) => {
                const changed = [...next, ...shownCurrencies].find(
                  (code) => next.includes(code) !== shownCurrencies.includes(code),
                );
                if (changed) handleSupportedCurrencyToggle(changed as CurrencyCode);
              }}
              className="flex-wrap justify-start gap-1.5 data-[variant=outline]:shadow-none"
            >
              {ALL_CURRENCIES.map(({ code, labelKey }) => (
                <ToggleGroupItem
                  key={code}
                  value={code}
                  aria-label={t(labelKey)}
                  disabled={code === watchCurrency}
                  className="rounded-md first:rounded-md last:rounded-md data-[variant=outline]:border-l flex-none px-3 data-[state=on]:bg-app-elevated data-[state=on]:text-app-text"
                >
                  {code}
                  {code === watchCurrency && (
                    <span className="ml-1 text-xs font-normal text-app-text-muted">
                      ({t('baseCurrencyAlwaysIncluded')})
                    </span>
                  )}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </SettingRow>
        </SettingsGroup>

        <SettingsGroup icon={Invoice01Icon} title={t('taxesAndFeesTitle')}>
          <SettingRow
            inline
            label={t('enableVat')}
            description={t('applyTaxOnOrders')}
            htmlFor="enableTax"
          >
            <Switch
              id="enableTax"
              checked={watchEnableTax === true}
              onCheckedChange={(on) => setFlag('enableTax', on)}
            />
          </SettingRow>
          {watchEnableTax && rateField('taxRate', 'vatRate', errors.taxRate?.message)}
          <SettingRow
            inline
            label={t('enableServiceFee')}
            description={t('addServiceFeeToOrders')}
            htmlFor="enableServiceCharge"
          >
            <Switch
              id="enableServiceCharge"
              checked={watchEnableServiceCharge === true}
              onCheckedChange={(on) => setFlag('enableServiceCharge', on)}
            />
          </SettingRow>
          {watchEnableServiceCharge &&
            rateField('serviceChargeRate', 'serviceFeeRate', errors.serviceChargeRate?.message)}
        </SettingsGroup>

        <SettingsGroup icon={ServingFoodIcon} title={t('serviceOptionsTitle')}>
          <SettingRow
            inline
            label={t('enableCoupons')}
            description={t('enableCouponsDesc')}
            htmlFor="enableCoupons"
          >
            <Switch
              id="enableCoupons"
              checked={watchEnableCoupons === true}
              onCheckedChange={(on) => setFlag('enableCoupons', on)}
            />
          </SettingRow>
          <SettingRow
            inline
            label={t('enableBarDisplay')}
            description={t('enableBarDisplayDesc')}
            htmlFor="barDisplayEnabled"
          >
            <Switch
              id="barDisplayEnabled"
              checked={watchBarDisplay === true}
              onCheckedChange={(on) => setFlag('barDisplayEnabled', on)}
            />
          </SettingRow>
          {/* Journee de service (lot 2 des roles, decision 7) */}
          <SettingRow
            label={t('serviceDayStart')}
            htmlFor="serviceDayStartHour"
            description={t('serviceDayStartDesc')}
            hint={
              <>
                {!canSetServiceDay && (
                  <FieldDescription>{t('serviceDayNeedsMoney')}</FieldDescription>
                )}
                {errors.serviceDayStartHour && (
                  <FieldError>{errors.serviceDayStartHour.message}</FieldError>
                )}
              </>
            }
          >
            <Select
              disabled={!canSetServiceDay}
              value={String(watch('serviceDayStartHour') ?? 6)}
              onValueChange={(v) =>
                setValue('serviceDayStartHour', Number(v), { shouldDirty: true })
              }
            >
              <SelectTrigger id="serviceDayStartHour" className="w-full @md/field-group:w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SERVICE_DAY_HOURS.map((hour) => (
                  <SelectItem key={hour} value={String(hour)}>
                    {`${String(hour).padStart(2, '0')}:00`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingRow>
        </SettingsGroup>

        <PaymentMethodsSettings initialMethods={initialPaymentMethods} />
        <ExportDataSettings />
      </div>
    </TabsContent>
  );
}
