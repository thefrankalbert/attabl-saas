'use client';

import { useTranslations } from 'next-intl';
import { Card, CardContent } from '@/components/ui/card';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
  InputGroupTextarea,
} from '@/components/ui/input-group';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { OnboardingData } from '@/app/onboarding/page';

const CTA_PRESETS = [
  { key: 'qrCtaScan', value: 'Scannez pour commander' },
  { key: 'qrCtaMenu', value: 'Scannez pour voir le menu' },
  { key: 'qrCtaDiscover', value: 'Scannez pour découvrir' },
  { key: 'qrCtaCard', value: 'Scannez notre carte' },
];

interface LaunchTextTabProps {
  data: OnboardingData;
  updateData: (data: Partial<OnboardingData>) => void;
}

export function LaunchTextTab({ data, updateData }: LaunchTextTabProps) {
  const t = useTranslations('onboarding');

  return (
    <Card>
      <CardContent className="p-4">
        <FieldGroup className="gap-5">
          <Field>
            <FieldLabel htmlFor="qrCta">{t('qrCtaLabel')}</FieldLabel>
            <ToggleGroup
              type="single"
              variant="outline"
              value={data.qrCta}
              onValueChange={(v) => {
                if (v) updateData({ qrCta: v });
              }}
              aria-label={t('qrCtaLabel')}
              className="flex w-full flex-wrap justify-start gap-2 data-[variant=outline]:shadow-none"
            >
              {CTA_PRESETS.map((preset) => (
                <ToggleGroupItem
                  key={preset.key}
                  value={preset.value}
                  className="h-auto min-h-11 flex-none rounded-md px-3 text-xs first:rounded-md last:rounded-md data-[variant=outline]:border-l sm:min-h-9"
                >
                  {t(preset.key)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <InputGroup>
              <InputGroupInput
                id="qrCta"
                value={data.qrCta}
                onChange={(e) => updateData({ qrCta: e.target.value })}
                placeholder={t('qrCtaLabel')}
                maxLength={60}
              />
              <InputGroupAddon align="inline-end">
                <InputGroupText className="tabular-nums">
                  {data.qrCta?.length ?? 0}/60
                </InputGroupText>
              </InputGroupAddon>
            </InputGroup>
            <FieldDescription>{t('qrCtaHelp')}</FieldDescription>
          </Field>

          <Field>
            <FieldLabel htmlFor="qrDescription">{t('qrDescriptionLabel')}</FieldLabel>
            <InputGroup>
              <InputGroupTextarea
                id="qrDescription"
                value={data.qrDescription}
                onChange={(e) => updateData({ qrDescription: e.target.value })}
                placeholder={t('qrDescriptionLabel')}
                rows={2}
                maxLength={120}
              />
              <InputGroupAddon align="block-end">
                <InputGroupText className="ml-auto tabular-nums">
                  {data.qrDescription?.length ?? 0}/120
                </InputGroupText>
              </InputGroupAddon>
            </InputGroup>
          </Field>
        </FieldGroup>
      </CardContent>
    </Card>
  );
}
