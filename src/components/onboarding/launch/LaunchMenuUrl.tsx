'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowUpRight01Icon, CheckmarkCircle02Icon, Copy01Icon } from '@hugeicons/core-free-icons';

import { Card, CardContent } from '@/components/ui/card';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group';

import { Ico } from '../onboarding-ui';

interface LaunchMenuUrlProps {
  menuUrl: string;
  accentColor: string;
}

export function LaunchMenuUrl({ menuUrl, accentColor }: LaunchMenuUrlProps) {
  const t = useTranslations('onboarding');
  const [copied, setCopied] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Cleanup du minuteur si l'ecran est quitte avant la fin des 2 s.
  useEffect(
    () => () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    [],
  );

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(menuUrl);
      setCopied(true);
      if (resetTimer.current) clearTimeout(resetTimer.current);
      resetTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API not available
    }
  };

  return (
    <Card className="mb-3">
      <CardContent className="p-3">
        <Field className="gap-2">
          <FieldLabel htmlFor="menuUrl">{t('menuLinkLabel')}</FieldLabel>
          <InputGroup className="h-11">
            <InputGroupInput id="menuUrl" readOnly value={menuUrl} className="font-mono text-xs" />
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-sm"
                aria-label={t('copyUrl')}
                title={t('copyUrl')}
                onClick={handleCopyUrl}
              >
                <Ico
                  icon={copied ? CheckmarkCircle02Icon : Copy01Icon}
                  className={copied ? 'text-status-success' : undefined}
                />
              </InputGroupButton>
              <InputGroupButton size="icon-sm" asChild>
                <a
                  href={menuUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t('openMenuUrl')}
                  title={t('openMenuUrl')}
                >
                  <Ico icon={ArrowUpRight01Icon} />
                </a>
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
          {copied && (
            <FieldDescription role="status" style={{ color: accentColor }}>
              {t('urlCopied')}
            </FieldDescription>
          )}
        </Field>
      </CardContent>
    </Card>
  );
}
