'use client';

import Link from 'next/link';
import { useFormContext } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import { Laptop, Smartphone, Tablet } from 'lucide-react';
import {
  APPAREILS,
  GRAVITES,
  TYPES_COMMERCE,
  TYPES_RETOUR,
  type Appareil,
  type BetaFeedbackFormValues,
  type BetaFeedbackInput,
} from '@/lib/validations/beta-feedback.schema';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { BetaChoiceCards } from './BetaChoiceCards';

const FIELD =
  'min-h-[44px] rounded-xl border-zinc-200 bg-white text-base text-zinc-950 focus-visible:border-zinc-400 focus-visible:ring-0 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50';
const LABEL = 'text-sm font-semibold text-zinc-950 dark:text-zinc-50';

const APPAREIL_ICON: Record<Appareil, typeof Smartphone> = {
  iphone: Smartphone,
  android: Smartphone,
  ordinateur: Laptop,
  tablette: Tablet,
};

/** Les champs du formulaire de retours, lus depuis le contexte react-hook-form. */
export function BetaFeedbackFields() {
  const t = useTranslations('betaFeedback');
  const form = useFormContext<BetaFeedbackFormValues, unknown, BetaFeedbackInput>();
  const recontact = form.watch('recontact');

  return (
    <>
      <FormField
        control={form.control}
        name="prenom"
        render={({ field }) => (
          <FormItem className="space-y-2">
            <FormLabel className={LABEL}>{t('firstName')}</FormLabel>
            <FormControl>
              <Input
                {...field}
                autoComplete="given-name"
                placeholder={t('firstNamePlaceholder')}
                className={FIELD}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="typeCommerce"
        render={({ field }) => (
          <FormItem className="space-y-2">
            <FormLabel className={LABEL}>{t('business')}</FormLabel>
            <Select value={field.value ?? ''} onValueChange={field.onChange}>
              <FormControl>
                <SelectTrigger className={FIELD}>
                  <SelectValue placeholder={t('businessPlaceholder')} />
                </SelectTrigger>
              </FormControl>
              <SelectContent>
                {TYPES_COMMERCE.map((v) => (
                  <SelectItem key={v} value={v} className="min-h-[44px]">
                    {t(`businessTypes.${v}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="appareil"
        render={({ field }) => (
          <FormItem className="space-y-2">
            <FormLabel className={LABEL}>{t('device')}</FormLabel>
            <FormControl>
              <BetaChoiceCards
                name="appareil"
                ariaLabel={t('device')}
                columns={2}
                value={field.value}
                onChange={field.onChange}
                options={APPAREILS.map((v) => {
                  const Icon = APPAREIL_ICON[v];
                  return {
                    value: v,
                    label: t(`devices.${v}`),
                    icon: <Icon className="h-5 w-5" aria-hidden="true" />,
                  };
                })}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="typeRetour"
        render={({ field }) => (
          <FormItem className="space-y-2">
            <FormLabel className={LABEL}>{t('kind')}</FormLabel>
            <FormControl>
              <BetaChoiceCards
                name="typeRetour"
                ariaLabel={t('kind')}
                columns={2}
                value={field.value}
                onChange={field.onChange}
                options={TYPES_RETOUR.map((v) => ({
                  value: v,
                  label: t(`kinds.${v}`),
                  hint: t(`kindHints.${v}`),
                }))}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="ecran"
        render={({ field }) => (
          <FormItem className="space-y-2">
            <FormLabel className={LABEL}>{t('screen')}</FormLabel>
            <FormControl>
              <Input
                {...field}
                value={field.value ?? ''}
                placeholder={t('screenPlaceholder')}
                className={FIELD}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="description"
        render={({ field }) => (
          <FormItem className="space-y-2">
            <FormLabel className={LABEL}>{t('description')}</FormLabel>
            <FormControl>
              <Textarea
                {...field}
                rows={5}
                placeholder={t('descriptionPlaceholder')}
                className="min-h-[130px] resize-y rounded-xl border-zinc-200 bg-white text-base text-zinc-950 focus-visible:border-zinc-400 focus-visible:ring-0 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50"
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="gravite"
        render={({ field }) => (
          <FormItem className="space-y-2">
            <FormLabel className={LABEL}>{t('severity')}</FormLabel>
            <FormControl>
              <BetaChoiceCards
                name="gravite"
                ariaLabel={t('severity')}
                columns={3}
                value={field.value}
                onChange={field.onChange}
                options={GRAVITES.map((v) => ({
                  value: v,
                  label: t(`severities.${v}`),
                  hint: t(`severityHints.${v}`),
                }))}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="recontact"
        render={({ field }) => (
          <FormItem className="flex min-h-[44px] flex-row items-center gap-3 space-y-0">
            <FormControl>
              <Checkbox
                checked={field.value}
                onCheckedChange={(c) => field.onChange(c === true)}
                className="h-5 w-5 rounded-md border-zinc-300 data-[state=checked]:border-zinc-900 data-[state=checked]:bg-zinc-900 data-[state=checked]:text-white dark:border-zinc-700 dark:data-[state=checked]:border-zinc-50 dark:data-[state=checked]:bg-zinc-50 dark:data-[state=checked]:text-zinc-900"
              />
            </FormControl>
            <FormLabel className="cursor-pointer text-[15px] font-medium text-zinc-950 dark:text-zinc-50">
              {t('recontact')}
            </FormLabel>
          </FormItem>
        )}
      />

      {recontact && (
        <FormField
          control={form.control}
          name="whatsapp"
          render={({ field }) => (
            <FormItem className="space-y-2">
              <FormLabel className={LABEL}>{t('whatsapp')}</FormLabel>
              <FormControl>
                <Input
                  {...field}
                  value={field.value ?? ''}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder={t('whatsappPlaceholder')}
                  className={FIELD}
                />
              </FormControl>
              <p className="text-xs leading-snug text-zinc-500 dark:text-zinc-400">
                {t.rich('whatsappInfo', {
                  privacy: (chunks) => (
                    <Link href="/privacy" className="underline underline-offset-2">
                      {chunks}
                    </Link>
                  ),
                })}
              </p>
              <FormMessage />
            </FormItem>
          )}
        />
      )}
    </>
  );
}
