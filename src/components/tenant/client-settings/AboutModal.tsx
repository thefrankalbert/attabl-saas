'use client';

import { useId, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';

interface AboutModalProps {
  name: string;
  description?: string | null;
  address?: string;
  phone?: string | null;
  onClose: () => void;
}

/** Le client demande "A propos" du restaurant; Attabl n'apparait qu'en signature. */
export function AboutModal({ name, description, address, phone, onClose }: AboutModalProps) {
  const t = useTranslations('tenant');
  const tc = useTranslations('common');
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useFocusTrap(panelRef, true);

  return (
    <div className="fixed inset-0 z-[1001] flex items-end justify-center">
      <div
        onClick={onClose}
        className="absolute inset-0"
        style={{ backgroundColor: 'rgba(26,26,26,0.6)' }}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative w-full max-w-lg overflow-hidden outline-none rounded-t-2xl bg-white"
        style={{ boxShadow: '0 -2px 16px rgba(0,0,0,0.08)' }}
      >
        <div
          className="flex items-center justify-between px-4 py-4"
          style={{ borderBottom: '1px solid rgb(238, 238, 238)' }}
        >
          <div className="w-8" />
          <h2 id={titleId} className="text-base font-bold" style={{ color: 'rgb(26, 26, 26)' }}>
            {t('aboutTitle')}
          </h2>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] rounded-full bg-app-elevated"
            aria-label={tc('close')}
          >
            <HugeiconsIcon
              icon={Cancel01Icon}
              size={16}
              strokeWidth={1.5}
              className="h-4 w-4"
              style={{ color: 'rgb(176, 176, 176)' }}
            />
          </Button>
        </div>
        <div className="max-h-[85vh] overflow-y-auto px-10 py-10 pb-20">
          <div className="mx-auto max-w-xs space-y-3 text-center text-[var(--color-ink)]">
            <h3 className="text-xl font-bold">{name}</h3>
            <p className="text-[15px] leading-relaxed">{description || t('aboutAppSubtext')}</p>
            {address && <p className="text-[13px] text-[var(--color-ink-muted)]">{address}</p>}
            {phone && (
              <a href={`tel:${phone}`} className="inline-block py-3 text-[15px] font-semibold">
                {phone}
              </a>
            )}
          </div>
          <p className="mt-8 text-center text-[11px] text-[var(--color-ink-muted)]">
            {t('poweredBy')}
          </p>
        </div>
      </div>
    </div>
  );
}
