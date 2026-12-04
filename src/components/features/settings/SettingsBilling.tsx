'use client';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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

  return (
    <TabsContent value="billing" className="mt-0">
      <div className="space-y-6">
        {/* Currency Selector */}
        <div className="space-y-2">
          <Label htmlFor="currency">{t('currency')}</Label>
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
            <SelectTrigger id="currency" className="h-10 min-h-[44px] w-full sm:max-w-xs">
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
          <p className="text-xs text-app-text-secondary">
            {currencyLocked ? t('currencyLocked') : t('currencyUsedForPriceDisplay')}
          </p>
        </div>

        {/* Supported Currencies */}
        <div className="space-y-2">
          <Label>{t('supportedCurrencies')}</Label>
          <p className="text-xs text-app-text-secondary">{t('supportedCurrenciesDesc')}</p>
          <div className="flex flex-wrap gap-3 pt-1">
            {ALL_CURRENCIES.map(({ code, labelKey }) => {
              const isBase = code === watchCurrency;
              // The base currency is always accepted (see the Select handler above),
              // even when a stored list predates the current base: show it checked.
              const isChecked = isBase || (watchSupportedCurrencies as string[]).includes(code);
              return (
                <Label
                  key={code}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm cursor-pointer transition-colors ${
                    isChecked
                      ? 'border-status-success bg-status-success-bg text-status-success'
                      : 'border-app-border bg-app-elevated text-app-text-secondary'
                  } ${isBase ? 'opacity-80 cursor-default' : ''}`}
                >
                  {/* eslint-disable-next-line react/forbid-elements -- sr-only trigger backing a custom-styled Label toggle; shadcn Checkbox would break visual design */}
                  <input
                    type="checkbox"
                    checked={isChecked}
                    disabled={isBase}
                    aria-label={t(labelKey)}
                    onChange={() => handleSupportedCurrencyToggle(code)}
                    className="sr-only"
                  />
                  <span
                    className={`flex h-4 w-4 items-center justify-center rounded border ${
                      isChecked ? 'bg-status-success border-status-success' : 'border-app-border'
                    }`}
                  >
                    {isChecked && (
                      <svg
                        className="h-3 w-3 text-accent-text"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={3}
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  </span>
                  {t(labelKey)}
                  {isBase && (
                    <span className="text-xs text-app-text-muted">
                      ({t('baseCurrencyAlwaysIncluded')})
                    </span>
                  )}
                </Label>
              );
            })}
          </div>
        </div>

        {/* Tax Toggle + Rate */}
        <div className="space-y-3 p-4 rounded-lg border border-app-border">
          <div className="flex items-center justify-between">
            <div>
              <Label htmlFor="enableTax" className="text-sm font-medium text-app-text">
                {t('enableVat')}
              </Label>
              <p className="text-xs text-app-text-secondary mt-0.5">{t('applyTaxOnOrders')}</p>
            </div>
            <Label className="relative inline-flex items-center cursor-pointer">
              {/* eslint-disable-next-line react/forbid-elements -- sr-only peer backing a custom-styled toggle switch; shadcn Switch is not wired to react-hook-form register() here */}
              <input
                type="checkbox"
                id="enableTax"
                {...register('enableTax')}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-app-elevated peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-accent/20 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-accent-text after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-accent-text after:border-app-border after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-accent"></div>
            </Label>
          </div>

          {watchEnableTax && (
            <div className="flex flex-wrap items-center gap-3 pt-2 animate-in fade-in slide-in-from-top-2">
              <Label
                htmlFor="taxRate"
                className="text-sm text-app-text-secondary whitespace-nowrap"
              >
                {t('vatRate')}
              </Label>
              <div className="relative w-32">
                <Input
                  id="taxRate"
                  type="number"
                  min={0}
                  max={100}
                  step={0.1}
                  {...register('taxRate', { valueAsNumber: true })}
                  className="pr-8 min-h-[44px]"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-app-text-muted">
                  %
                </span>
              </div>
              {errors.taxRate && (
                <p className="text-xs text-status-error">{errors.taxRate.message}</p>
              )}
            </div>
          )}
        </div>

        {/* Service Charge Toggle + Rate */}
        <div className="space-y-3 p-4 rounded-lg border border-app-border">
          <div className="flex items-center justify-between">
            <div>
              <Label htmlFor="enableServiceCharge" className="text-sm font-medium text-app-text">
                {t('enableServiceFee')}
              </Label>
              <p className="text-xs text-app-text-secondary mt-0.5">{t('addServiceFeeToOrders')}</p>
            </div>
            <Label className="relative inline-flex items-center cursor-pointer">
              {/* eslint-disable-next-line react/forbid-elements -- sr-only peer backing a custom-styled toggle switch; shadcn Switch is not wired to react-hook-form register() here */}
              <input
                type="checkbox"
                id="enableServiceCharge"
                {...register('enableServiceCharge')}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-app-elevated peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-accent/20 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-accent-text after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-accent-text after:border-app-border after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-accent"></div>
            </Label>
          </div>

          {watchEnableServiceCharge && (
            <div className="flex flex-wrap items-center gap-3 pt-2 animate-in fade-in slide-in-from-top-2">
              <Label
                htmlFor="serviceChargeRate"
                className="text-sm text-app-text-secondary whitespace-nowrap"
              >
                {t('serviceFeeRate')}
              </Label>
              <div className="relative w-32">
                <Input
                  id="serviceChargeRate"
                  type="number"
                  min={0}
                  max={100}
                  step={0.1}
                  {...register('serviceChargeRate', { valueAsNumber: true })}
                  className="pr-8 min-h-[44px]"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-app-text-muted">
                  %
                </span>
              </div>
              {errors.serviceChargeRate && (
                <p className="text-xs text-status-error">{errors.serviceChargeRate.message}</p>
              )}
            </div>
          )}
        </div>

        {/* Coupons Toggle */}
        <div className="space-y-3 p-4 rounded-lg border border-app-border">
          <div className="flex items-center justify-between">
            <div>
              <Label htmlFor="enableCoupons" className="text-sm font-medium text-app-text">
                {t('enableCoupons')}
              </Label>
              <p className="text-xs text-app-text-secondary mt-0.5">{t('enableCouponsDesc')}</p>
            </div>
            <Label className="relative inline-flex items-center cursor-pointer">
              {/* eslint-disable-next-line react/forbid-elements -- sr-only peer backing a custom-styled toggle switch; shadcn Switch is not wired to react-hook-form register() here */}
              <input
                type="checkbox"
                id="enableCoupons"
                {...register('enableCoupons')}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-app-elevated rounded-full peer peer-checked:bg-accent transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-accent/40 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-app-card after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full" />
            </Label>
          </div>
        </div>

        {/* Bar Display / Preparation Zones Toggle */}
        <div className="space-y-3 p-4 rounded-lg border border-app-border">
          <div className="flex items-center justify-between">
            <div>
              <Label htmlFor="barDisplayEnabled" className="text-sm font-medium text-app-text">
                {t('enableBarDisplay')}
              </Label>
              <p className="text-xs text-app-text-secondary mt-0.5">{t('enableBarDisplayDesc')}</p>
            </div>
            <Label className="relative inline-flex items-center cursor-pointer">
              {/* eslint-disable-next-line react/forbid-elements -- sr-only peer backing a custom-styled toggle switch; shadcn Switch is not wired to react-hook-form register() here */}
              <input
                type="checkbox"
                id="barDisplayEnabled"
                {...register('barDisplayEnabled')}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-app-elevated rounded-full peer peer-checked:bg-accent transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-accent/40 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-app-card after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full" />
            </Label>
          </div>
        </div>

        {/* Journee de service (lot 2 des roles, decision 7) */}
        <div className="space-y-3 p-4 rounded-lg border border-app-border">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <Label htmlFor="serviceDayStartHour" className="text-sm font-medium text-app-text">
                {t('serviceDayStart')}
              </Label>
              <p className="text-xs text-app-text-secondary mt-0.5">{t('serviceDayStartDesc')}</p>
              {!canSetServiceDay && (
                <p className="text-xs text-app-text-muted mt-0.5">{t('serviceDayNeedsMoney')}</p>
              )}
            </div>
            <Select
              disabled={!canSetServiceDay}
              value={String(watch('serviceDayStartHour') ?? 6)}
              onValueChange={(v) =>
                setValue('serviceDayStartHour', Number(v), { shouldDirty: true })
              }
            >
              <SelectTrigger id="serviceDayStartHour" className="min-h-[44px] w-full sm:w-32">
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
          </div>
          {errors.serviceDayStartHour && (
            <p className="text-xs text-status-error">{errors.serviceDayStartHour.message}</p>
          )}
        </div>

        <PaymentMethodsSettings initialMethods={initialPaymentMethods} />
        <ExportDataSettings />
      </div>
    </TabsContent>
  );
}
