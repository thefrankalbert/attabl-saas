'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Alert02Icon,
  Loading03Icon,
  MailValidation01Icon,
  RefreshIcon,
} from '@hugeicons/core-free-icons';
import Link from 'next/link';
import { AuthCard } from './AuthCard';
import { setAuthSceneOverride } from './auth-scenes';

interface ConfirmationSentScreenProps {
  email: string;
  emailUndelivered: boolean;
  /** A resend was accepted by the server (which never says if it was delivered). */
  resendRequested: boolean;
  resending: boolean;
  resendCooldown: number;
  onResend: () => void;
}

/**
 * Post-signup "check your inbox" screen. Rendered by AuthForm inside AuthShell
 * (which already provides the brand header + fade-up entrance), so this only
 * renders the confirmation card, styled with the shared .auth-shell zinc tokens.
 */
function ConfirmationSentScreen({
  email,
  emailUndelivered,
  resendRequested,
  resending,
  resendCooldown,
  onResend,
}: ConfirmationSentScreenProps) {
  const tConfirm = useTranslations('auth.confirm');
  // Tant que le premier envoi a echoue et qu'aucun renvoi n'a ete demande, rien
  // a l'ecran ne doit laisser croire qu'un e-mail est parti.
  const undelivered = emailUndelivered && !resendRequested;

  // Cet ecran remplace le formulaire d'inscription sans changer de route: il
  // demande sa propre photo et sa propre phrase au cadre, et les rend en partant.
  useEffect(() => {
    setAuthSceneOverride(undelivered ? 'confirmUndelivered' : 'confirm');
    return () => setAuthSceneOverride(null);
  }, [undelivered]);

  return (
    <div>
      <div className="mb-7 text-center">
        <h1 className="auth-serif auth-title mb-2">
          {undelivered ? tConfirm('undeliveredTitle') : tConfirm('title')}
        </h1>
        <p className="text-sm text-[var(--secondary)]">
          {undelivered
            ? tConfirm('undeliveredTo')
            : resendRequested
              ? tConfirm('resentTo')
              : tConfirm('sentTo')}
        </p>
      </div>

      <AuthCard>
        <div className="flex flex-col items-center gap-3 text-center">
          {undelivered ? (
            <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--err-border)] bg-[var(--err-bg)]">
              <HugeiconsIcon
                icon={Alert02Icon}
                size={18}
                strokeWidth={1.5}
                className="h-[18px] w-[18px] text-[var(--err-fg)]"
                aria-hidden="true"
              />
            </div>
          ) : (
            <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--ok-border)] bg-[var(--ok-bg)]">
              <HugeiconsIcon
                icon={MailValidation01Icon}
                size={18}
                strokeWidth={1.5}
                className="h-[18px] w-[18px] text-[var(--ok-fg)]"
                aria-hidden="true"
              />
            </div>
          )}
          <p className="break-all text-sm font-medium text-[var(--heading)]">{email}</p>
          {!undelivered && (
            <p className="text-[13.5px] leading-[1.5] text-[var(--secondary)]">
              {tConfirm('instructions')}
            </p>
          )}

          {undelivered && (
            <div className="flex w-full items-center gap-2 rounded-lg border border-[var(--err-border)] bg-[var(--err-bg)] px-3 py-2 text-[13px] text-[var(--err-fg)]">
              <HugeiconsIcon
                icon={Alert02Icon}
                size={14}
                strokeWidth={1.5}
                className="h-[14px] w-[14px] shrink-0"
                aria-hidden="true"
              />
              <span className="text-left">{tConfirm('deliveryWarning')}</span>
            </div>
          )}

          <Button
            type="button"
            variant="outline"
            onClick={onResend}
            disabled={resending || resendCooldown > 0}
            className="auth-btn-secondary mt-1 disabled:opacity-50"
          >
            {resending ? (
              <>
                <HugeiconsIcon
                  icon={Loading03Icon}
                  size={16}
                  strokeWidth={1.5}
                  className="h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
                {tConfirm('resendSending')}
              </>
            ) : resendCooldown > 0 ? (
              tConfirm('resendCooldown', { seconds: resendCooldown })
            ) : (
              <>
                <HugeiconsIcon
                  icon={RefreshIcon}
                  size={16}
                  strokeWidth={1.5}
                  className="h-4 w-4"
                  aria-hidden="true"
                />
                {tConfirm('resendButton')}
              </>
            )}
          </Button>

          {resendRequested && emailUndelivered && (
            <p className="text-[13px] leading-[1.5] text-[var(--secondary)]">
              {tConfirm('resentSupport')}
            </p>
          )}

          {!undelivered && (
            <p className="text-xs text-[var(--muted)]">
              {tConfirm('spamHint')}{' '}
              <Button
                type="button"
                variant="ghost"
                onClick={onResend}
                disabled={resendCooldown > 0}
                className="inline h-auto p-0 font-medium text-[var(--fg)] underline transition-colors hover:text-[var(--subtle)] disabled:opacity-50"
              >
                {resendCooldown > 0
                  ? tConfirm('resendHereCooldown', { seconds: resendCooldown })
                  : tConfirm('resendHere')}
              </Button>
              .
            </p>
          )}
        </div>
      </AuthCard>

      <p className="mt-6 text-center text-sm text-[var(--secondary)]">
        <Link href="/login" className="auth-link">
          {tConfirm('backToLogin')}
        </Link>
      </p>
    </div>
  );
}

export { ConfirmationSentScreen };
