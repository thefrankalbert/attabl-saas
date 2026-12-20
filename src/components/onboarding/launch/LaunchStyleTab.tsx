'use client';

import { useTranslations } from 'next-intl';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldContent, FieldLabel, FieldTitle } from '@/components/ui/field';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import type { QRTemplateId } from '@/types/qr-design.types';
import type { OnboardingData } from '@/app/onboarding/page';
import { TemplateMiniPreview } from './TemplateMiniPreview';

const TEMPLATES: Array<{ id: QRTemplateId; labelKey: string }> = [
  { id: 'minimal', labelKey: 'qrTemplateMinimal' },
  { id: 'carte', labelKey: 'qrTemplateCarte' },
  { id: 'chevalet', labelKey: 'qrTemplateChevalet' },
];

const QR_STYLES: Array<{
  id: OnboardingData['qrStyle'];
  fg: string;
  bg: string;
  labelKey: string;
}> = [
  { id: 'classic', fg: '#000000', bg: '#FFFFFF', labelKey: 'qrStyleClassic' },
  { id: 'branded', fg: 'primary', bg: '#FFFFFF', labelKey: 'qrStyleBranded' },
];

interface LaunchStyleTabProps {
  data: OnboardingData;
  updateData: (data: Partial<OnboardingData>) => void;
}

export function LaunchStyleTab({ data, updateData }: LaunchStyleTabProps) {
  const t = useTranslations('onboarding');

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="p-4">
          <CardTitle className="text-base">{t('styleTemplateLabel')}</CardTitle>
          <CardDescription>{t('qrTemplateCaption')}</CardDescription>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          <RadioGroup
            value={data.qrTemplate}
            onValueChange={(v) => updateData({ qrTemplate: v as QRTemplateId })}
            aria-label={t('styleTemplateLabel')}
            className="grid-cols-2 gap-3 sm:grid-cols-3"
          >
            {TEMPLATES.map((tmpl) => (
              <FieldLabel key={tmpl.id} htmlFor={`qr-tmpl-${tmpl.id}`}>
                <Field className="items-center gap-3 p-3">
                  <TemplateMiniPreview templateId={tmpl.id} data={data} />
                  <div className="flex items-center justify-center gap-2">
                    <RadioGroupItem id={`qr-tmpl-${tmpl.id}`} value={tmpl.id} />
                    <FieldTitle>{t(tmpl.labelKey)}</FieldTitle>
                  </div>
                </Field>
              </FieldLabel>
            ))}
          </RadioGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="p-4">
          <CardTitle className="text-base">{t('qrColorLabel')}</CardTitle>
          <CardDescription>{t('qrColorCaption')}</CardDescription>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          <RadioGroup
            value={data.qrStyle}
            onValueChange={(v) => updateData({ qrStyle: v as OnboardingData['qrStyle'] })}
            aria-label={t('qrColorLabel')}
            className="grid-cols-1 gap-3 sm:grid-cols-2"
          >
            {QR_STYLES.map((style) => (
              <FieldLabel key={style.id} htmlFor={`qr-style-${style.id}`}>
                <Field orientation="horizontal">
                  <span
                    className="flex size-9 shrink-0 items-center justify-center rounded-md border"
                    style={{ backgroundColor: style.bg }}
                  >
                    <span
                      className="size-4 rounded-sm"
                      style={{
                        backgroundColor:
                          style.fg === 'primary' ? data.primaryColor || '#000' : style.fg,
                      }}
                    />
                  </span>
                  <FieldContent>
                    <FieldTitle>{t(style.labelKey)}</FieldTitle>
                  </FieldContent>
                  <RadioGroupItem id={`qr-style-${style.id}`} value={style.id ?? ''} />
                </Field>
              </FieldLabel>
            ))}
          </RadioGroup>
        </CardContent>
      </Card>
    </div>
  );
}
