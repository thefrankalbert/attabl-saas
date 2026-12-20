'use client';

import { forwardRef, useEffect, useRef, useState } from 'react';
import type { QRDesignConfig } from '@/types/qr-design.types';
import { TEMPLATE_REGISTRY } from '@/components/qr/templates';

// --- Types ---------------------------------------------

interface QRPreviewProps {
  config: QRDesignConfig;
  url: string;
  tenantName: string;
  tableName?: string;
  logoUrl?: string;
}

// --- Fit scale -----------------------------------------

const MM_TO_PX = 3.78;
const PREVIEW_BOX = 340; // px - the card is scaled to fit this box either way

function fitScale(widthMm: number, heightMm: number, boxWidth: number): number {
  const wpx = widthMm * MM_TO_PX;
  const hpx = heightMm * MM_TO_PX;
  return Math.min(boxWidth / wpx, PREVIEW_BOX / hpx, 1);
}

// --- Component -----------------------------------------

export const QRPreview = forwardRef<HTMLDivElement, QRPreviewProps>(function QRPreview(
  { config, url, tenantName, tableName, logoUrl },
  ref,
) {
  const TemplateComponent = TEMPLATE_REGISTRY[config.templateId];

  // A phone is narrower than the preview box: fit the card to the real width.
  const boxRef = useRef<HTMLDivElement>(null);
  const [boxWidth, setBoxWidth] = useState(PREVIEW_BOX);
  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      const { width } = entry.contentRect;
      if (width > 0) setBoxWidth(Math.min(PREVIEW_BOX, width));
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const scale = fitScale(config.templateWidth, config.templateHeight, boxWidth);

  return (
    <div className="bg-app-bg border border-app-border rounded-xl p-4 sm:p-8 flex items-center justify-center min-h-[400px]">
      <div ref={boxRef} className="relative flex items-center justify-center w-full min-w-0 h-full">
        {/* Scaled template container - ref for html2canvas capture */}
        <div
          ref={ref}
          style={{
            transform: `scale(${scale})`,
            transformOrigin: 'center',
          }}
        >
          <TemplateComponent
            config={config}
            url={url}
            tenantName={tenantName}
            tableName={tableName}
            logoUrl={logoUrl}
          />
        </div>
      </div>
    </div>
  );
});
