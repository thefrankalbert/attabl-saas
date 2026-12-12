'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { useFormContext } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import { WhatsappIcon } from '@hugeicons/core-free-icons';
import { TYPES_COMMERCE, type TypeCommerce } from '@/lib/validations/beta-feedback.schema';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { BetaIconTile } from './BetaIconTile';

export const FIELD_CLASS =
  'min-h-[44px] rounded-xl border-zinc-200 bg-white text-base text-zinc-950 focus-visible:border-zinc-400 focus-visible:ring-0 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50';
export const LABEL_CLASS = 'text-sm font-semibold text-zinc-950 dark:text-zinc-50';

/** Ce que les deux formulaires demandent a la fin : qui est la personne, et comment lui repondre. */
interface ContactValues {
  prenom: string;
  typeCommerce?: TypeCommerce;
  recontact: boolean;
  whatsapp?: string;
}

/**
 * `extra` : un champ de plus place a cote de l'activite (l'appareil, pour le parcours
 * "Mon experience"), sur deux colonnes des le telephone pour que l'ecran tienne sans
 * defiler ; le prenom et le recontact prennent alors toute la ligne.
 */
export function BetaContactFields({ extra }: { extra?: ReactNode }) {
  const t = useTranslations('betaFeedback');
  const form = useFormContext<ContactValues>();
  const recontact = form.watch('recontact');

  return (
    <div className={extra ? 'grid grid-cols-2 gap-3' : 'grid gap-3 sm:grid-cols-2'}>
      <FormField
        control={form.control}
        name="prenom"
        render={({ field }) => (
          <FormItem className={extra ? 'col-span-2 space-y-1' : 'space-y-1'}>
            <FormLabel className={LABEL_CLASS}>{t('firstName')}</FormLabel>
            <FormControl>
              <Input
                {...field}
                autoComplete="given-name"
                placeholder={t('firstNamePlaceholder')}
                className={FIELD_CLASS}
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
          <FormItem className="space-y-1">
            <FormLabel className={LABEL_CLASS}>{t('business')}</FormLabel>
            <Select value={field.value ?? ''} onValueChange={field.onChange}>
              <FormControl>
                <SelectTrigger className={FIELD_CLASS}>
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

      {extra}

      <div
        className={`flex flex-col gap-2 rounded-xl border border-zinc-200 p-3 dark:border-zinc-800 ${extra ? 'col-span-2' : 'sm:col-span-2'}`}
      >
        <FormField
          control={form.control}
          name="recontact"
          render={({ field }) => (
            <FormItem className="flex min-h-[44px] flex-row items-center gap-3 space-y-0">
              <BetaIconTile icon={WhatsappIcon} className="max-sm:hidden" />
              <FormLabel className="flex-1 cursor-pointer whitespace-nowrap text-sm sm:text-[15px] font-medium leading-snug text-zinc-950 dark:text-zinc-50">
                {t('recontact')}
              </FormLabel>
              <FormControl>
                <Checkbox
                  checked={field.value}
                  onCheckedChange={(c) => field.onChange(c === true)}
                  className="size-6 shrink-0 rounded-md border-zinc-300 data-[state=checked]:border-zinc-900 data-[state=checked]:bg-zinc-900 data-[state=checked]:text-white dark:border-zinc-700 dark:data-[state=checked]:border-zinc-50 dark:data-[state=checked]:bg-zinc-50 dark:data-[state=checked]:text-zinc-900"
                />
              </FormControl>
            </FormItem>
          )}
        />

        {/* Place reservee : le champ est masque, pas retire, pour que la carte ne change
            pas de hauteur quand on coche ou decoche la case. */}
        <div
          className={recontact ? undefined : 'invisible'}
          aria-hidden={!recontact}
          inert={!recontact}
        >
          <FormField
            control={form.control}
            name="whatsapp"
            render={({ field }) => (
              <FormItem className="space-y-1">
                <FormLabel className={LABEL_CLASS}>{t('whatsapp')}</FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    value={field.value ?? ''}
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder={t('whatsappPlaceholder')}
                    className={FIELD_CLASS}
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
        </div>
      </div>
    </div>
  );
}
