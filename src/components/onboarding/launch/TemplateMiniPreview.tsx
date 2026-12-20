'use client';

import { useMemo } from 'react';
import { TEMPLATE_REGISTRY } from '@/components/qr/templates';
import type { QRTemplateId } from '@/types/qr-design.types';
import { TEMPLATE_DEFAULTS } from '@/types/qr-design.types';
import { onboardingDataToQRConfig } from '@/lib/qr/onboarding-qr-config';
import type { OnboardingData } from '@/app/onboarding/page';

const PREVIEW_HEIGHT = 128;
const PREVIEW_WIDTH = 104;

/** Renders a real template at mini scale for the template picker */
export function TemplateMiniPreview({
  templateId,
  data,
}: {
  templateId: QRTemplateId;
  data: OnboardingData;
}) {
  const config = useMemo(() => onboardingDataToQRConfig(data, templateId), [data, templateId]);

  const TemplateComponent = TEMPLATE_REGISTRY[templateId];
  const defaults = TEMPLATE_DEFAULTS[templateId];

  const height = defaults.height * 3.78;
  const width = defaults.width * 3.78;
  const scale = Math.min(PREVIEW_HEIGHT / height, PREVIEW_WIDTH / width);

  return (
    <div className="flex items-center justify-center" style={{ height: PREVIEW_HEIGHT }}>
      <div className="overflow-hidden" style={{ width: width * scale, height: height * scale }}>
        <div style={{ width, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
          <TemplateComponent
            config={config}
            url="https://attabl.com"
            tenantName={data.tenantName || 'Mon resto'}
            logoUrl={data.logoUrl || undefined}
          />
        </div>
      </div>
    </div>
  );
}
