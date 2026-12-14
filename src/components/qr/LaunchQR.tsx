'use client';

import { useRef, useState, useCallback, useSyncExternalStore } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Download04Icon, Image01Icon, Loading03Icon } from '@hugeicons/core-free-icons';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useTranslations } from 'next-intl';
import { logger } from '@/lib/logger';
import type { QRDesignConfig } from '@/types/qr-design.types';
import { TEMPLATE_DEFAULTS } from '@/types/qr-design.types';
import { TEMPLATE_REGISTRY } from '@/components/qr/templates';
import { createQrPdf, addQrPng } from '@/lib/qr/pdf';

interface LaunchQRProps {
  config: QRDesignConfig;
  url: string;
  tenantName: string;
  logoUrl?: string;
}

export function LaunchQR({ config, url, tenantName, logoUrl }: LaunchQRProps) {
  const t = useTranslations('onboarding');
  const [downloading, setDownloading] = useState<'pdf' | 'png' | null>(null);
  const templateRef = useRef<HTMLDivElement>(null);
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  const TemplateComponent = TEMPLATE_REGISTRY[config.templateId];
  const defaults = TEMPLATE_DEFAULTS[config.templateId];

  // Scale to fit within the onboarding panel (~300px wide)
  const templateWidthPx = config.templateWidth * 3.78;
  const scale = Math.min(280 / templateWidthPx, 0.7);

  const downloadAs = useCallback(
    async (format: 'pdf' | 'png') => {
      if (!templateRef.current) return;
      setDownloading(format);

      try {
        const html2canvas = (await import('html2canvas-pro')).default;
        const { captureElementToCanvas } = await import('@/lib/qr/capture-template');

        const canvas = await captureElementToCanvas(templateRef.current, html2canvas);

        const slug = tenantName.toLowerCase().replace(/\s/g, '-');

        if (format === 'png') {
          const link = document.createElement('a');
          link.download = `qr-${slug}.png`;
          link.href = canvas.toDataURL('image/png');
          link.click();
        } else {
          const { jsPDF } = await import('jspdf');
          const pdfWidth = defaults.width;
          const pdfHeight = defaults.height;

          const pdf = createQrPdf(jsPDF, {
            orientation: pdfWidth > pdfHeight ? 'landscape' : 'portrait',
            unit: 'mm',
            format: [pdfWidth, pdfHeight],
          });

          const imgData = canvas.toDataURL('image/png');
          addQrPng(pdf, imgData, 0, 0, pdfWidth, pdfHeight);
          pdf.save(`qr-${slug}.pdf`);
        }
      } catch (err) {
        logger.error('[LaunchQR] export failed', err);
        toast.error(t('qrExportError'));
      } finally {
        setDownloading(null);
      }
    },
    [tenantName, defaults.width, defaults.height, t],
  );

  if (!mounted) {
    return (
      <div className="p-4 rounded-xl border border-app-border bg-app-card">
        <div className="flex items-center justify-center min-h-[200px]">
          <div className="w-32 h-32 bg-app-elevated rounded-lg animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-app-border bg-app-card overflow-hidden">
      {/* Template Preview - dot pattern background */}
      <div
        className="bg-app-elevated p-6 flex items-center justify-center min-h-[260px]"
        style={{
          backgroundImage: 'radial-gradient(circle, #d1d5db 1px, transparent 1px)',
          backgroundSize: '12px 12px',
        }}
      >
        <div
          ref={templateRef}
          style={{
            transform: `scale(${scale})`,
            transformOrigin: 'center',
          }}
        >
          <TemplateComponent config={config} url={url} tenantName={tenantName} logoUrl={logoUrl} />
        </div>
      </div>

      {/* Download Buttons */}
      <div className="flex flex-wrap gap-2 justify-center p-3 border-t border-app-border">
        <Button
          onClick={() => downloadAs('pdf')}
          disabled={downloading !== null}
          size="sm"
          className="bg-neutral-900 hover:bg-neutral-800 text-white rounded-lg text-xs"
        >
          {downloading === 'pdf' ? (
            <HugeiconsIcon
              icon={Loading03Icon}
              size={14}
              strokeWidth={1.5}
              className="mr-1.5 animate-spin"
            />
          ) : (
            <HugeiconsIcon icon={Download04Icon} size={14} strokeWidth={1.5} className="mr-1.5" />
          )}
          {t('downloadPDF')}
        </Button>
        <Button
          onClick={() => downloadAs('png')}
          disabled={downloading !== null}
          size="sm"
          variant="outline"
          className="rounded-lg text-xs"
        >
          {downloading === 'png' ? (
            <HugeiconsIcon
              icon={Loading03Icon}
              size={14}
              strokeWidth={1.5}
              className="mr-1.5 animate-spin"
            />
          ) : (
            <HugeiconsIcon icon={Image01Icon} size={14} strokeWidth={1.5} className="mr-1.5" />
          )}
          {t('downloadPNG')}
        </Button>
      </div>
    </div>
  );
}
