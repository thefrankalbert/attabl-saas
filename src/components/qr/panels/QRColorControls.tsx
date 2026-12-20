'use client';

import { useTranslations } from 'next-intl';
import { ColorPicker } from '@/components/qr/ColorPicker';
import type { QRDesignConfig } from '@/types/qr-design.types';

interface QRColorControlsProps {
  config: QRDesignConfig;
  updateField: <K extends keyof QRDesignConfig>(key: K, value: QRDesignConfig[K]) => void;
}

/** Every color of the card, one compact row each. */
export function QRColorControls({ config, updateField }: QRColorControlsProps) {
  const t = useTranslations('qrCodes');

  return (
    <div className="grid grid-cols-1 gap-2">
      <ColorPicker
        label={t('qrColor')}
        value={config.qrFgColor}
        onChange={(c) => updateField('qrFgColor', c)}
      />
      <ColorPicker
        label={t('qrBgColorLabel')}
        value={config.qrBgColor}
        onChange={(c) => updateField('qrBgColor', c)}
      />
      <ColorPicker
        label={t('textColor')}
        value={config.templateTextColor}
        onChange={(c) => updateField('templateTextColor', c)}
      />
      {/* Minimal has no accented element, so its accent control would be a
          no-op - only show it for templates that render the accent color. */}
      {config.templateId !== 'minimal' && (
        <ColorPicker
          label={t('accentColor')}
          value={config.templateAccentColor}
          onChange={(c) => updateField('templateAccentColor', c)}
        />
      )}
    </div>
  );
}
