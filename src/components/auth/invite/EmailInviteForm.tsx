'use client';

import { useEffect, useRef, useState } from 'react';
import type { TurnstileInstance } from '@marsidev/react-turnstile';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  CheckmarkCircle02Icon,
  Loading03Icon,
  ViewIcon,
  ViewOffIcon,
} from '@hugeicons/core-free-icons';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useTranslations } from 'next-intl';
import { passwordIssueMessage } from '@/lib/validations/password-rules';
import { PasswordRulesList, usePasswordIssueText } from '@/components/auth/PasswordRules';
import { SecurityCheck } from '@/components/auth/SecurityCheck';
import { cleControleSupabase } from '@/lib/turnstile-client';

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';

/**
 * Invitation par E-MAIL : creation du compte (nom + mot de passe) ou adhesion
 * par la session d'un compte existant. Deplace tel quel depuis la page
 * d'acceptation (lot 4) : la page verifie maintenant le jeton et aiguille entre
 * ce formulaire et le parcours du lien WhatsApp.
 */
export function EmailInviteForm({
  token,
  firstName,
}: {
  token: string;
  /** Prenom saisi par le responsable (lien WhatsApp converti en e-mail). */
  firstName?: string | null;
}) {
  const t = useTranslations('auth.invite');
  // La redirection differee est annulee si l'ecran est demonte avant (audit PR #550 F3).
  const redirectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (redirectTimer.current) clearTimeout(redirectTimer.current);
    },
    [],
  );
  const tForm = useTranslations('auth.form');
  const tPw = useTranslations('auth.passwordRules');
  const passwordIssueText = usePasswordIssueText();

  const [loading, setLoading] = useState(false);
  const [joining, setJoining] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [fullName, setFullName] = useState(firstName ?? '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  // Jeton Turnstile transmis au serveur Auth par la connexion automatique qui
  // suit la creation du compte. Il ne sert qu'une fois: remis a zero a chaque reponse.
  const [captchaToken, setCaptchaToken] = useState('');
  const widgetRef = useRef<TurnstileInstance | undefined>(undefined);

  // Success state
  if (success) {
    return (
      <div className="w-full">
        <div className="text-center">
          <HugeiconsIcon
            icon={CheckmarkCircle02Icon}
            size={48}
            strokeWidth={1.5}
            className="mx-auto mb-4 h-12 w-12 text-[var(--ok-fg)]"
            aria-hidden="true"
          />
          <h1 className="auth-serif auth-title mb-2">{t('successTitle')}</h1>
          <p className="text-sm text-[var(--secondary)]">{t('successRedirect')}</p>
          <HugeiconsIcon
            icon={Loading03Icon}
            size={20}
            strokeWidth={1.5}
            className="mx-auto mt-4 h-5 w-5 animate-spin text-[var(--muted)]"
            aria-hidden="true"
          />
        </div>
      </div>
    );
  }

  // Adhesion d'un compte qui existe DEJA: aucun mot de passe a saisir (le
  // serveur l'ignorait, ce qui faisait croire a l'invite qu'il en changeait
  // un). Le serveur exige a la place la session du titulaire; s'il n'y en a
  // pas, il repond 401 et on renvoie vers la connexion, qui ramene ici.
  const handleJoinWithAccount = async () => {
    setError(null);
    setJoining(true);
    try {
      const res = await fetch('/api/invitations/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const data: { success?: boolean; tenantSlug?: string; error?: string } = await res.json();

      if (!res.ok) {
        setError(data.error || t('acceptError'));
        setNeedsLogin(res.status === 401);
        return;
      }

      setSuccess(true);
      redirectTimer.current = setTimeout(() => {
        // Rechargement complet VOULU: l'invitation vient de creer une
        // appartenance, et seul un chargement serveur neuf lit la session et
        // les droits a jour. `router.push` garderait le cache client d'avant.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- rechargement complet voulu apres acceptation d'une invitation (2026-11-13)
        window.location.href = `/sites/${data.tenantSlug}/admin`;
      }, 2000);
    } catch {
      setError(t('serverError'));
    } finally {
      setJoining(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password !== confirmPassword) {
      setError(t('passwordMismatch'));
      return;
    }

    // Memes regles que le serveur et que la politique Auth (12 caracteres,
    // minuscule, majuscule, chiffre, symbole): le message nomme TOUT ce qui manque.
    const passwordIssue = passwordIssueMessage(password);
    if (passwordIssue) {
      setError(passwordIssueText(passwordIssue) ?? t('acceptError'));
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/invitations/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, full_name: fullName, password, captchaToken }),
      });

      const data: {
        success?: boolean;
        tenantSlug?: string;
        error?: string;
        captchaFailed?: boolean;
        code?: string;
        pwned?: boolean;
      } = await res.json();

      if (!res.ok) {
        const weakMessage =
          data.code === 'WEAK_PASSWORD' ? tPw(data.pwned ? 'pwned' : 'rejected') : null;
        setError(weakMessage ?? (data.error || t('acceptError')));
        return;
      }

      // Compte cree, mais le serveur Auth a refuse le jeton de verification: pas de
      // session. On le dit au lieu d'envoyer vers un espace qui renvoie a la connexion.
      if (data.captchaFailed) {
        setError(t('captchaRetry'));
        return;
      }

      setSuccess(true);
      redirectTimer.current = setTimeout(() => {
        // Rechargement complet VOULU: l'invitation vient de creer une
        // appartenance, et seul un chargement serveur neuf lit la session et
        // les droits a jour. `router.push` garderait le cache client d'avant.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- rechargement complet voulu apres acceptation d'une invitation (2026-11-13)
        window.location.href = `/sites/${data.tenantSlug}/admin`;
      }, 2000);
    } catch {
      setError(t('serverError'));
    } finally {
      setLoading(false);
      setCaptchaToken('');
      widgetRef.current?.reset();
    }
  };

  return (
    <div className="w-full">
      <div>
        {/* Header */}
        <div className="mb-6">
          <h1 className="auth-serif auth-title mb-2 break-words">
            {firstName ? t('titleName', { name: firstName }) : t('title')}
          </h1>
          <p className="text-[15px] text-[var(--secondary)]">{t('subtitle')}</p>
        </div>

        {/* Compte existant: aucun mot de passe a saisir, la session suffit. Le
            serveur exige qu'elle porte l'adresse invitee. */}
        <div className="mb-6 space-y-2">
          <Button
            type="button"
            variant="outline"
            className="auth-btn-secondary h-auto min-h-[var(--auth-button)] whitespace-normal px-5 py-2"
            disabled={joining || loading}
            onClick={handleJoinWithAccount}
          >
            {joining ? (
              <>
                <HugeiconsIcon
                  icon={Loading03Icon}
                  size={16}
                  strokeWidth={1.5}
                  className="mr-2 h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
                {t('joining')}
              </>
            ) : (
              t('joinWithAccount')
            )}
          </Button>
          {needsLogin && (
            <p className="text-center text-xs text-[var(--muted)]">{t('loginHint')}</p>
          )}
        </div>

        {/* Form */}
        <form method="post" onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="fullName" className="text-[13.5px] font-medium text-[var(--fg)]">
              {t('fullNameLabel')}
            </Label>
            <Input
              id="fullName"
              type="text"
              placeholder={t('fullNamePlaceholder')}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
              minLength={2}
              maxLength={100}
              className="auth-input placeholder:text-[var(--muted)] focus-visible:border-[var(--fg)] focus-visible:ring-[3px] focus-visible:ring-[var(--ring)] focus-visible:ring-offset-0"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="password" className="text-[13.5px] font-medium text-[var(--fg)]">
              {t('passwordLabel')}
            </Label>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                aria-describedby="password-rules"
                placeholder={tForm('passwordPlaceholderSignup')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                maxLength={100}
                className="auth-input placeholder:text-[var(--muted)] focus-visible:border-[var(--fg)] focus-visible:ring-[3px] focus-visible:ring-[var(--ring)] focus-visible:ring-offset-0 pr-12"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={showPassword ? tForm('hidePassword') : tForm('showPassword')}
                aria-pressed={showPassword}
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-1 top-1/2 h-8 w-8 -translate-y-1/2 text-[var(--muted)] hover:bg-transparent hover:text-[var(--fg)]"
              >
                {showPassword ? (
                  <HugeiconsIcon
                    icon={ViewOffIcon}
                    size={16}
                    strokeWidth={1.5}
                    className="h-4 w-4"
                    aria-hidden="true"
                  />
                ) : (
                  <HugeiconsIcon
                    icon={ViewIcon}
                    size={16}
                    strokeWidth={1.5}
                    className="h-4 w-4"
                    aria-hidden="true"
                  />
                )}
              </Button>
            </div>
            <div id="password-rules">
              <PasswordRulesList password={password} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="confirmPassword" className="text-[13.5px] font-medium text-[var(--fg)]">
              {t('confirmLabel')}
            </Label>
            <div className="relative">
              <Input
                id="confirmPassword"
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder={t('confirmPlaceholder')}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                maxLength={100}
                className="auth-input placeholder:text-[var(--muted)] focus-visible:border-[var(--fg)] focus-visible:ring-[3px] focus-visible:ring-[var(--ring)] focus-visible:ring-offset-0 pr-12"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={showConfirmPassword ? tForm('hidePassword') : tForm('showPassword')}
                aria-pressed={showConfirmPassword}
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                className="absolute right-1 top-1/2 h-8 w-8 -translate-y-1/2 text-[var(--muted)] hover:bg-transparent hover:text-[var(--fg)]"
              >
                {showConfirmPassword ? (
                  <HugeiconsIcon
                    icon={ViewOffIcon}
                    size={16}
                    strokeWidth={1.5}
                    className="h-4 w-4"
                    aria-hidden="true"
                  />
                ) : (
                  <HugeiconsIcon
                    icon={ViewIcon}
                    size={16}
                    strokeWidth={1.5}
                    className="h-4 w-4"
                    aria-hidden="true"
                  />
                )}
              </Button>
            </div>
          </div>

          {error && (
            <Alert
              variant="destructive"
              className="rounded-lg border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--err-fg)]"
            >
              <AlertDescription className="text-sm">{error}</AlertDescription>
            </Alert>
          )}

          <Button type="submit" className="auth-btn-primary" disabled={loading}>
            {loading ? (
              <>
                <HugeiconsIcon
                  icon={Loading03Icon}
                  size={16}
                  strokeWidth={1.5}
                  className="mr-2 h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
                {t('submitting')}
              </>
            ) : (
              t('submit')
            )}
          </Button>
          {TURNSTILE_SITE_KEY && (
            <SecurityCheck
              siteKey={cleControleSupabase(TURNSTILE_SITE_KEY).siteKey}
              invisible={cleControleSupabase(TURNSTILE_SITE_KEY).invisible}
              token={captchaToken}
              onToken={setCaptchaToken}
              widgetRef={widgetRef}
            />
          )}
        </form>

        {/* Divider */}
        <div className="relative my-6">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-[var(--border)]" />
          </div>
          <div className="relative flex justify-center text-[13px]">
            <span className="bg-[var(--card)] px-3 text-[var(--muted)]">{t('or')}</span>
          </div>
        </div>

        {/* Login link */}
        <p className="text-center text-sm text-[var(--secondary)]">
          {t('hasAccount')}{' '}
          <Link href="/login" className="auth-link">
            {t('login')}
          </Link>
        </p>
      </div>

      {/* Help text below card */}
      <p className="mx-auto mt-6 max-w-sm text-center text-xs leading-relaxed text-[var(--muted)]">
        {t('helpText')}
      </p>
    </div>
  );
}
