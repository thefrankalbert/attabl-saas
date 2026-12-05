'use client';

import { useId, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { HugeiconsIcon } from '@hugeicons/react';
import { Call02Icon, Cancel01Icon, Mail01Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { BURKINA_PHONE_DIGITS, BURKINA_PHONE_DISPLAY } from '@/components/marketing/home/whatsapp';
import { SettingsRow } from './SettingsPrimitives';

export function HelpModal({ tenantName, onClose }: { tenantName: string; onClose: () => void }) {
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
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-lg overflow-hidden outline-none rounded-t-2xl bg-white"
        style={{ boxShadow: '0 -2px 16px rgba(0,0,0,0.08)' }}
      >
        <div
          className="flex items-center justify-between px-4 py-4"
          style={{ borderBottom: '1px solid rgb(238, 238, 238)' }}
        >
          <div className="w-8" />
          <h2 id={titleId} className="text-base font-bold" style={{ color: 'rgb(26, 26, 26)' }}>
            {t('helpModalTitle')}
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

        <div className="py-2">
          <SettingsRow
            icon={
              <HugeiconsIcon
                icon={Mail01Icon}
                size={18}
                strokeWidth={1.5}
                className="h-[18px] w-[18px]"
              />
            }
            label={t('helpEmailLabel')}
            subtitle={t('helpEmailSubtitle')}
            onClick={() => {
              window.location.href = `mailto:support@attabl.com?subject=${encodeURIComponent(
                `[${tenantName}] Demande d'assistance`,
              )}`;
              onClose();
            }}
          />
          <SettingsRow
            icon={
              <HugeiconsIcon
                icon={Call02Icon}
                size={18}
                strokeWidth={1.5}
                className="h-[18px] w-[18px]"
              />
            }
            label={t('helpCallBurkinaLabel')}
            subtitle={BURKINA_PHONE_DISPLAY}
            onClick={() => {
              window.location.href = `tel:+${BURKINA_PHONE_DIGITS}`;
              onClose();
            }}
          />
          <SettingsRow
            icon={
              <HugeiconsIcon
                icon={Call02Icon}
                size={18}
                strokeWidth={1.5}
                className="h-[18px] w-[18px]"
              />
            }
            label={t('helpCallChadLabel')}
            subtitle={t('helpCallChadSubtitle')}
            onClick={() => {
              window.location.href = 'tel:+23564940372';
              onClose();
            }}
          />
        </div>
      </div>
    </div>
  );
}
