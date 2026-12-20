'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Image01Icon,
  LinkSquare02Icon,
  PaintBoardIcon,
  QrCode01Icon,
} from '@hugeicons/core-free-icons';
import { SettingRow, SettingsGroup } from '@/components/admin/shared/SettingRow';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { TabsContent } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import type { UseFormReturn } from 'react-hook-form';
import type { SettingsFormValues } from '@/hooks/useSettingsData';

// --- Types -------------------------------------------------

interface SettingsBrandingProps {
  form: UseFormReturn<SettingsFormValues>;
  t: (key: string) => string;
}

// --- Component ---------------------------------------------

export default function SettingsBranding({ form, t }: SettingsBrandingProps) {
  const {
    register,
    watch,
    setValue,
    formState: { errors },
  } = form;
  const watchedPrimaryColor = watch('primaryColor');
  const watchedSecondaryColor = watch('secondaryColor');

  // Derive basePath from the current pathname (e.g. /sites/slug/admin/settings -> /sites/slug/admin)
  const pathname = usePathname();
  const basePath = pathname.replace(/\/settings.*$/, '');

  return (
    <TabsContent value="branding" className="mt-0">
      <div className="space-y-4">
        <SettingsGroup icon={PaintBoardIcon} title={t('brandColorsTitle')}>
          <SettingRow
            label={t('primaryColor')}
            htmlFor="primaryColor"
            description={t('usedForButtonsAndTitles')}
            hint={
              errors.primaryColor ? (
                <p className="mt-0.5 text-xs text-status-error">{errors.primaryColor.message}</p>
              ) : undefined
            }
          >
            {/* eslint-disable-next-line react/forbid-elements -- <input type="color"> is the CLAUDE.md-documented exception (no shadcn equivalent) */}
            <input
              type="color"
              aria-label={t('primaryColor')}
              value={watchedPrimaryColor}
              onChange={(e) => setValue('primaryColor', e.target.value)}
              className="size-9 shrink-0 cursor-pointer rounded-lg border border-app-border p-1"
            />
            <Input id="primaryColor" {...register('primaryColor')} className="w-28 font-mono" />
          </SettingRow>
          <SettingRow
            label={t('secondaryColor')}
            htmlFor="secondaryColor"
            description={t('usedForTextOnColoredBg')}
            hint={
              errors.secondaryColor ? (
                <p className="mt-0.5 text-xs text-status-error">{errors.secondaryColor.message}</p>
              ) : undefined
            }
          >
            {/* eslint-disable-next-line react/forbid-elements -- <input type="color"> is the CLAUDE.md-documented exception (no shadcn equivalent) */}
            <input
              type="color"
              aria-label={t('secondaryColor')}
              value={watchedSecondaryColor}
              onChange={(e) => setValue('secondaryColor', e.target.value)}
              className="size-9 shrink-0 cursor-pointer rounded-lg border border-app-border p-1"
            />
            <Input id="secondaryColor" {...register('secondaryColor')} className="w-28 font-mono" />
          </SettingRow>
          <SettingRow label={t('buttonPreview')}>
            <Button
              type="button"
              className="transition-transform active:scale-95"
              style={{
                backgroundColor: watchedPrimaryColor,
                color: watchedSecondaryColor,
              }}
            >
              {t('orderButtonPreview')}
            </Button>
          </SettingRow>
        </SettingsGroup>

        <SettingsGroup icon={Image01Icon} title={t('categoryImagesTitle')}>
          <SettingRow
            label={t('categoryIllustrationsToggle')}
            description={t('categoryIllustrationsToggleDesc')}
          >
            <Switch
              aria-label={t('categoryIllustrationsToggle')}
              checked={watch('categoryIllustrations') !== false}
              onCheckedChange={(on) => setValue('categoryIllustrations', on, { shouldDirty: true })}
            />
          </SettingRow>
        </SettingsGroup>

        <SettingsGroup icon={QrCode01Icon} title={t('qrCodesTitle')}>
          <SettingRow label={t('qrCodesTitle')} description={t('qrCodesDescription')}>
            <Button asChild variant="outline" size="sm">
              <Link href={`${basePath}/qr-codes`}>
                <HugeiconsIcon icon={LinkSquare02Icon} strokeWidth={1.5} size={16} />
                {t('openQrCodes')}
              </Link>
            </Button>
          </SettingRow>
        </SettingsGroup>
      </div>
    </TabsContent>
  );
}
