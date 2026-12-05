'use client';

import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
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
    <div className="space-y-6">
      {/* CTA Presets */}
      <div>
        <p className="mb-2 text-sm font-medium">{t('qrCtaLabel')}</p>
        <div className="mb-3 flex flex-wrap gap-2">
          {CTA_PRESETS.map((preset) => {
            const isActive = data.qrCta === preset.value;
            return (
              <Button
                key={preset.key}
                type="button"
                variant={isActive ? 'secondary' : 'outline'}
                aria-pressed={isActive}
                onClick={() => updateData({ qrCta: preset.value })}
                className="h-auto min-h-9 rounded-lg px-3.5 py-2 text-xs font-medium"
              >
                {t(preset.key)}
              </Button>
            );
          })}
        </div>
        <Input
          type="text"
          value={data.qrCta}
          onChange={(e) => updateData({ qrCta: e.target.value })}
          placeholder={t('qrCtaLabel')}
          maxLength={60}
        />
      </div>

      {/* Description */}
      <div>
        <p className="mb-2 text-sm font-medium">{t('qrDescriptionLabel')}</p>
        <Textarea
          value={data.qrDescription}
          onChange={(e) => updateData({ qrDescription: e.target.value })}
          placeholder={t('qrDescriptionLabel')}
          rows={2}
          maxLength={120}
          className="resize-none"
        />
      </div>
    </div>
  );
}
