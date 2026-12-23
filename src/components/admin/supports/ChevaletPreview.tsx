/* eslint-disable @next/next/no-img-element */
'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { QRCodeSVG } from 'qrcode.react';
import type { ChevaletConfig } from '@/types/supports.types';
import {
  CHEVALET_H_CM,
  CHEVALET_W_CM,
  chevaletTaglineMaxWidthCm,
} from '@/lib/utils/chevalet-layout';

// Echelle pleine: 1cm = 28px. Reduite quand la place manque.
const SCALE = 28;
const W_CM = CHEVALET_W_CM;
const H_CM = CHEVALET_H_CM;
export const PREVIEW_WIDTH_PX = W_CM * SCALE; // 607.6px

interface ChevaletPreviewProps {
  config: ChevaletConfig;
  logoUrl: string | null;
  previewRef?: React.RefObject<HTMLDivElement | null>;
}

function Panel({
  config,
  logoUrl,
  label,
  isVersoBgOnly,
  scale,
}: {
  scale: number;
  config: ChevaletConfig;
  logoUrl: string | null;
  label: string;
  isVersoBgOnly?: boolean;
}) {
  return (
    <div className="flex flex-col items-center gap-1">
      <span className="text-[10px] font-semibold text-app-text-muted tracking-widest uppercase">
        {label}
      </span>
      <div
        style={{
          width: W_CM * scale,
          height: H_CM * scale,
          backgroundColor: config.background,
          position: 'relative',
          overflow: 'hidden',
          borderRadius: 4,
        }}
      >
        {isVersoBgOnly ? (
          // Verso "logo seul" - show logo regardless of recto logo.visible toggle
          logoUrl && (
            <img
              src={logoUrl}
              alt="Logo"
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                transform: 'translate(-50%, -50%)',
                width: config.logo.width * scale,
                objectFit: 'contain',
              }}
            />
          )
        ) : (
          <>
            {/* Logo */}
            {config.logo.visible && logoUrl && (
              <img
                src={logoUrl}
                alt="Logo"
                style={{
                  position: 'absolute',
                  left: config.logo.x * scale,
                  top: config.logo.y * scale,
                  width: config.logo.width * scale,
                  objectFit: 'contain',
                }}
              />
            )}

            {/* Nom */}
            {config.name.visible && (
              <span
                style={{
                  position: 'absolute',
                  left: config.name.x * scale,
                  top: config.name.y * scale,
                  fontSize: config.name.fontSize * (scale / SCALE),
                  color: config.accentColor,
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  lineHeight: 1.2,
                }}
              >
                {config.name.text}
              </span>
            )}

            {/* Tagline */}
            {config.tagline.visible && (
              <span
                style={{
                  position: 'absolute',
                  left: config.tagline.x * scale,
                  top: config.tagline.y * scale,
                  fontSize: config.tagline.fontSize * (scale / SCALE),
                  color: config.accentColor,
                  opacity: 0.75,
                  maxWidth: chevaletTaglineMaxWidthCm(config.tagline, config.qrCode) * scale,
                  lineHeight: 1.3,
                }}
              >
                {config.tagline.text}
              </span>
            )}

            {/* QR Code */}
            <div
              style={{
                position: 'absolute',
                left: config.qrCode.x * scale,
                top: config.qrCode.y * scale,
                width: config.qrCode.width * scale,
                height: config.qrCode.width * scale,
              }}
            >
              <QRCodeSVG
                value={config.qrCode.menuUrl || 'https://attabl.com'}
                size={config.qrCode.width * scale}
                fgColor="#000000"
                bgColor="#FFFFFF"
                aria-hidden="true"
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function ChevaletPreview({ config, logoUrl, previewRef }: ChevaletPreviewProps) {
  const t = useTranslations('sidebar.supports');
  const regionRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(SCALE);

  // Le chevalet entier tient dans la largeur disponible (jamais rogne).
  useEffect(() => {
    const el = regionRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      if (width > 0) setScale(Math.min(SCALE, width / W_CM));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={regionRef}
      tabIndex={0}
      role="region"
      aria-label={t('previewRegionLabel')}
      className="flex flex-col items-center gap-4 w-full overflow-x-auto"
    >
      {/* Recto */}
      <div ref={previewRef}>
        <Panel scale={scale} config={config} logoUrl={logoUrl} label={t('rectoLabel')} />
      </div>

      {/* Verso - seulement si pas "none" */}
      {config.verso !== 'none' && (
        <Panel
          scale={scale}
          config={config}
          logoUrl={logoUrl}
          label={t('versoLabel')}
          isVersoBgOnly={config.verso === 'logo'}
        />
      )}
    </div>
  );
}
