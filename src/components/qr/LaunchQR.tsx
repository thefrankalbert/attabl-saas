'use client';

import { useRef, useState, useCallback, useSyncExternalStore } from 'react';
import { Download, FileImage, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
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
    return <Skeleton className="h-80 w-full rounded-xl" />;
  }

  return (
    <Card className="overflow-hidden">
      <CardContent className="flex min-h-64 items-center justify-center bg-muted/50 p-6">
        <div
          ref={templateRef}
          style={{
            transform: `scale(${scale})`,
            transformOrigin: 'center',
          }}
        >
          <TemplateComponent config={config} url={url} tenantName={tenantName} logoUrl={logoUrl} />
        </div>
      </CardContent>
      <CardFooter className="flex-col gap-3 border-t p-4">
        <p className="text-center text-sm text-muted-foreground">{t('qrExportDescription')}</p>
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
          <Button
            type="button"
            onClick={() => downloadAs('pdf')}
            disabled={downloading !== null}
            className="min-h-11"
          >
            {downloading === 'pdf' ? <Loader2 className="animate-spin" /> : <Download />}
            {t('downloadPDF')}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => downloadAs('png')}
            disabled={downloading !== null}
            className="min-h-11"
          >
            {downloading === 'png' ? <Loader2 className="animate-spin" /> : <FileImage />}
            {t('downloadPNG')}
          </Button>
        </div>
      </CardFooter>
    </Card>
  );
}
