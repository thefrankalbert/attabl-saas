'use client';
import {
  Download01Icon,
  FileCodeIcon,
  FileImageIcon,
  Loading03Icon,
} from '@hugeicons/core-free-icons';

import { useState, useCallback, type RefObject } from 'react';
import { useTimeZone, useTranslations } from 'next-intl';
import { isoToZonedDay, resolveTenantTimezone } from '@/lib/timezones';
import { toast } from 'sonner';
import { HugeiconsIcon } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import { logger } from '@/lib/logger';
import { createQrPdf, addQrPng } from '@/lib/qr/pdf';
import { captureElementToCanvas } from '@/lib/qr/capture-template';
import type { QRDesignConfig } from '@/types/qr-design.types';

// --- Types ---------------------------------------------

interface QRExportBarProps {
  config: QRDesignConfig;
  previewRef: RefObject<HTMLDivElement | null>;
  tenantSlug: string;
  /** D5: called after a successful export of signed table QR codes. */
  onExported?: () => void;
}

type ExportAction = 'pdf' | 'png' | 'svg' | null;

// --- Helpers ------------------------------------------

function buildFilename(slug: string, ext: string, timeZone?: string): string {
  const date = isoToZonedDay(new Date().toISOString(), timeZone ?? resolveTenantTimezone({}));
  return `qr-${slug}-${date}.${ext}`;
}

async function getHtml2Canvas(): Promise<(typeof import('html2canvas-pro'))['default']> {
  const mod = await import('html2canvas-pro');
  return mod.default;
}

async function getJsPDF(): Promise<(typeof import('jspdf'))['jsPDF']> {
  const mod = await import('jspdf');
  return mod.jsPDF;
}

// --- Component -----------------------------------------

export function QRExportBar({ config, previewRef, tenantSlug, onExported }: QRExportBarProps) {
  const t = useTranslations('qrCodes');
  const timeZone = useTimeZone();
  const [loading, setLoading] = useState<ExportAction>(null);

  // --- PDF Export -------------------------------------

  const downloadPDF = useCallback(async () => {
    const el = previewRef.current;
    if (!el) return;
    // The QR SVG is appended asynchronously (dynamic import + effect); capturing
    // before it paints would rasterize a QR-less card. Guard like downloadSVG.
    if (!el.querySelector('svg')) {
      logger.warn('[QRExportBar] QR not rendered yet, PDF export aborted');
      toast.error(t('exportNotReady'));
      return;
    }

    setLoading('pdf');
    try {
      const html2canvas = await getHtml2Canvas();
      const jsPDF = await getJsPDF();

      const canvas = await captureElementToCanvas(el, html2canvas);

      const imgData = canvas.toDataURL('image/png');
      const pdfWidth = config.templateWidth;
      const pdfHeight = config.templateHeight;

      const pdf = createQrPdf(jsPDF, {
        orientation: pdfWidth > pdfHeight ? 'landscape' : 'portrait',
        unit: 'mm',
        format: [pdfWidth, pdfHeight],
      });

      addQrPng(pdf, imgData, 0, 0, pdfWidth, pdfHeight);
      pdf.save(buildFilename(tenantSlug, 'pdf', timeZone));
      onExported?.();
    } catch (err) {
      logger.error('[QRExportBar] PDF export failed', err);
      toast.error(t('exportError'));
    } finally {
      setLoading(null);
    }
  }, [
    previewRef,
    config.templateWidth,
    config.templateHeight,
    tenantSlug,
    timeZone,
    t,
    onExported,
  ]);

  // --- PNG Export -------------------------------------

  const downloadPNG = useCallback(async () => {
    const el = previewRef.current;
    if (!el) return;
    if (!el.querySelector('svg')) {
      logger.warn('[QRExportBar] QR not rendered yet, PNG export aborted');
      toast.error(t('exportNotReady'));
      return;
    }

    setLoading('png');
    try {
      const html2canvas = await getHtml2Canvas();

      const canvas = await captureElementToCanvas(el, html2canvas);

      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = buildFilename(tenantSlug, 'png', timeZone);
      link.href = dataUrl;
      link.click();
      onExported?.();
    } catch (err) {
      logger.error('[QRExportBar] PNG export failed', err);
      toast.error(t('exportError'));
    } finally {
      setLoading(null);
    }
  }, [previewRef, tenantSlug, timeZone, t, onExported]);

  // --- SVG Export -------------------------------------

  const downloadSVG = useCallback(() => {
    const el = previewRef.current;
    if (!el) return;

    setLoading('svg');
    try {
      const svgElement = el.querySelector('svg');
      if (!svgElement) {
        logger.warn('[QRExportBar] No SVG found inside preview');
        toast.error(t('exportNotReady'));
        return;
      }

      const serializer = new XMLSerializer();
      const svgString = serializer.serializeToString(svgElement);
      const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);

      const link = document.createElement('a');
      link.download = buildFilename(tenantSlug, 'svg', timeZone);
      link.href = url;
      link.click();

      URL.revokeObjectURL(url);
      onExported?.();
    } catch (err) {
      logger.error('[QRExportBar] SVG export failed', err);
      toast.error(t('exportError'));
    } finally {
      setLoading(null);
    }
  }, [previewRef, tenantSlug, timeZone, t, onExported]);

  // --- Render -----------------------------------------

  return (
    <div className="bg-app-card sm:sticky sm:bottom-0 border-t border-app-border p-4">
      <div className="flex items-center gap-3 flex-wrap">
        {/* PDF - always available */}
        <Button onClick={downloadPDF} disabled={loading !== null} className="gap-2">
          {loading === 'pdf' ? (
            <HugeiconsIcon
              size={16}
              icon={Loading03Icon}
              strokeWidth={1.5}
              className="animate-spin"
            />
          ) : (
            <HugeiconsIcon size={16} icon={Download01Icon} strokeWidth={1.5} />
          )}
          {loading === 'pdf' ? t('exporting') : t('exportPdf')}
        </Button>

        {/* PNG - client-side export is free for all; the paywall is enforced
            server-side on saving/assigning a design (see qr-design actions),
            not on export (which cannot be truly enforced client-side anyway). */}
        <Button
          variant="outline"
          onClick={downloadPNG}
          disabled={loading !== null}
          className="gap-2"
        >
          {loading === 'png' ? (
            <HugeiconsIcon
              size={16}
              icon={Loading03Icon}
              strokeWidth={1.5}
              className="animate-spin"
            />
          ) : (
            <HugeiconsIcon icon={FileImageIcon} size={16} strokeWidth={1.5} />
          )}
          {t('exportPng')}
        </Button>

        {/* SVG */}
        <Button
          variant="outline"
          onClick={downloadSVG}
          disabled={loading !== null}
          className="gap-2"
        >
          {loading === 'svg' ? (
            <HugeiconsIcon
              size={16}
              icon={Loading03Icon}
              strokeWidth={1.5}
              className="animate-spin"
            />
          ) : (
            <HugeiconsIcon icon={FileCodeIcon} size={16} strokeWidth={1.5} />
          )}
          {t('exportSvgOnly')}
        </Button>
        {/* Print lives in the Download tab (QRExportPanel) where QRPrintSheet
            provides the #qr-print-root isolation. Printing from here would print
            the whole admin shell, so no Print button in the customizer bar. */}
      </div>
    </div>
  );
}
