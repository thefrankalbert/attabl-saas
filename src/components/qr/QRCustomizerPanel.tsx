'use client';

import { useTranslations } from 'next-intl';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import {
  Image01Icon,
  Layout01Icon,
  PaintBoardIcon,
  QrCode01Icon,
  TextFontIcon,
} from '@hugeicons/core-free-icons';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { QRTemplatePicker } from '@/components/qr/panels/QRTemplatePicker';
import { QRColorControls } from '@/components/qr/panels/QRColorControls';
import { QRStyleControls } from '@/components/qr/panels/QRStyleControls';
import { QRLogoControls, QRTextControls } from '@/components/qr/panels/QRContentControls';
import { isQrScannable } from '@/lib/qr/qr-contrast';
import type { QRDesignConfig, QRTemplateId } from '@/types/qr-design.types';

interface QRCustomizerPanelProps {
  config: QRDesignConfig;
  updateField: <K extends keyof QRDesignConfig>(key: K, value: QRDesignConfig[K]) => void;
  setTemplate: (templateId: QRTemplateId) => void;
}

function Section({
  value,
  icon,
  title,
  summary,
  children,
}: {
  value: string;
  icon: IconSvgElement;
  title: string;
  /** Current choice, readable without opening the section. */
  summary: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <AccordionItem value={value} className="last:border-b-0">
      <AccordionTrigger className="min-h-14 gap-3 hover:no-underline">
        <span className="flex shrink-0 items-center gap-2 font-semibold text-app-text">
          <HugeiconsIcon icon={icon} size={16} strokeWidth={1.5} className="text-app-text-muted" />
          {title}
        </span>
        <span className="ml-auto flex min-w-0 items-center justify-end gap-1 text-xs font-normal text-app-text-muted">
          {summary}
        </span>
      </AccordionTrigger>
      <AccordionContent className="px-1 pt-1">{children}</AccordionContent>
    </AccordionItem>
  );
}

/** QR customizer: five short sections, the current choice shown on each header. */
export function QRCustomizerPanel({ config, updateField, setTemplate }: QRCustomizerPanelProps) {
  const t = useTranslations('qrCodes');
  const colors = [config.qrFgColor, config.qrBgColor, config.templateTextColor];

  return (
    <div className="space-y-3">
      {/* Outside the accordion: it must stay visible when "Colors" is closed. */}
      {!isQrScannable(config.qrFgColor, config.qrBgColor) && (
        <p
          role="status"
          className="rounded-lg bg-status-warning-bg px-3 py-2 text-xs leading-relaxed text-status-warning"
        >
          {t('qrColorsUnreadable')}
        </p>
      )}

      <Accordion
        type="single"
        collapsible
        defaultValue="template"
        className="rounded-xl border border-app-border bg-app-card px-4"
      >
        <Section
          value="template"
          icon={Layout01Icon}
          title={t('templateSection')}
          summary={t(`template_${config.templateId}_name`)}
        >
          <QRTemplatePicker config={config} setTemplate={setTemplate} />
        </Section>

        <Section
          value="colors"
          icon={PaintBoardIcon}
          title={t('colorsSection')}
          summary={colors.map((color, i) => (
            <span
              key={i}
              aria-hidden="true"
              className="h-4 w-4 rounded-full border border-app-border"
              style={{ backgroundColor: color }}
            />
          ))}
        >
          <QRColorControls config={config} updateField={updateField} />
        </Section>

        <Section
          value="logo"
          icon={Image01Icon}
          title={t('logoLabel')}
          summary={config.logo.enabled ? t('optionOn') : t('optionOff')}
        >
          <QRLogoControls config={config} updateField={updateField} />
        </Section>

        <Section
          value="text"
          icon={TextFontIcon}
          title={t('textSection')}
          summary={<span className="truncate">{config.ctaText}</span>}
        >
          <QRTextControls config={config} updateField={updateField} />
        </Section>

        <Section
          value="style"
          icon={QrCode01Icon}
          title={t('styleSection')}
          summary={t(`dot_${config.qrDotStyle}`)}
        >
          <QRStyleControls config={config} updateField={updateField} />
        </Section>
      </Accordion>
    </div>
  );
}
