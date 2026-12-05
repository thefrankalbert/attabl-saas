'use client';

import { FlashIcon, Settings02Icon, Time04Icon } from '@hugeicons/core-free-icons';
import type { IconSvgElement } from '@hugeicons/react';
import { useTranslations } from 'next-intl';

import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

import { Ico } from '../onboarding-ui';
import type { ConfigMode } from './types';

const modeIds: ConfigMode[] = ['complete', 'minimum', 'skip'];
const modeIcons: Record<ConfigMode, IconSvgElement> = {
  complete: Settings02Icon,
  minimum: FlashIcon,
  skip: Time04Icon,
};

const modeLabelKeys: Record<ConfigMode, string> = {
  complete: 'modeComplete',
  minimum: 'modeMinimum',
  skip: 'modeSkip',
};

const modeShortKeys: Record<ConfigMode, string> = {
  complete: 'modeCompleteShort',
  minimum: 'modeMinimumShort',
  skip: 'modeSkipShort',
};

const modeDescKeys: Record<ConfigMode, string> = {
  complete: 'modeCompleteDesc',
  minimum: 'modeMinimumDesc',
  skip: 'modeSkipDesc',
};

interface ModeSelectorProps {
  mode: ConfigMode;
  onModeChange: (mode: ConfigMode) => void;
}

export function ModeSelector({ mode, onModeChange }: ModeSelectorProps) {
  const t = useTranslations('onboarding');

  return (
    <div className="mb-6 grid gap-2">
      <ToggleGroup
        type="single"
        variant="outline"
        value={mode}
        onValueChange={(v) => {
          if (v) onModeChange(v as ConfigMode);
        }}
        className="w-full"
        aria-label={t('tablesModeLabel')}
      >
        {modeIds.map((id) => (
          <ToggleGroupItem
            key={id}
            value={id}
            aria-label={t(modeLabelKeys[id])}
            className="min-h-11 gap-2"
          >
            <Ico icon={modeIcons[id]} size={14} />
            {t(modeShortKeys[id])}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {/* Contraste AA en clair et en sombre (text-app-text-muted: 2,15 a 3,15). */}
      <p className="text-xs leading-relaxed text-app-text-secondary">{t(modeDescKeys[mode])}</p>
    </div>
  );
}
