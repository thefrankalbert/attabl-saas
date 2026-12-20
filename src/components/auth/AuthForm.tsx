'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Loading03Icon,
  MailValidation01Icon,
  ViewIcon,
  ViewOffIcon,
} from '@hugeicons/core-free-icons';
import Link from 'next/link';
import { HONEYPOT_FIELD } from '@/lib/honeypot';
import { cn } from '@/lib/utils';
import { HIT_AREA_ICON_POSITIONED, HIT_AREA_ROW_UP_POSITIONED } from '@/lib/ui/hit-area';
import { GoogleIcon } from './GoogleIcon';
import { AuthCard } from './AuthCard';
import { ConfirmationSentScreen } from './ConfirmationSentScreen';
import { useAuthForm } from './useAuthForm';
import { PasswordStrengthLine } from './PasswordRules';
import { SecurityCheck } from './SecurityCheck';
import { cleControleSupabase } from '@/lib/turnstile-client';

interface AuthFormProps {
  mode: 'login' | 'signup';
}

// Hauteurs et marges resserrees sur ecran court (tablette paysage): la regle 12
// interdit le defilement de l'inscription de 660 a 810 px de haut.
const inputClass =
  'auth-input placeholder:text-[var(--muted)] focus-visible:border-[var(--fg)] focus-visible:ring-[3px] focus-visible:ring-[var(--ring)] focus-visible:ring-offset-0';
const labelClass = 'text-[13.5px] font-medium text-[var(--fg)]';

function AuthForm({ mode }: AuthFormProps) {
  const tForm = useTranslations('auth.form');
  const tErr = useTranslations('auth.errors');

  const {
    isConfirmed,
    isAccountDeleted,
    fromApp,
    urlError,
    loading,
    oauthLoading,
    error,
    email,
    setEmail,
    password,
    setPassword,
    restaurant,
    setRestaurant,
    showPassword,
    setShowPassword,
    confirmationSent,
    emailUndelivered,
    resending,
    resendCooldown,
    honeypotRef,
    cfToken,
    setCfToken,
    captchaToken,
    setCaptchaToken,
    widgetRef,
    widgetAuthRef,
    turnstileSiteKey,
    handleOAuthLogin,
    handleSubmit,
    isLogin,
    handleResendConfirmation,
    resendRequested,
  } = useAuthForm(mode);

  // Show confirmation sent screen after signup
  if (confirmationSent) {
    return (
      <ConfirmationSentScreen
        email={email}
        emailUndelivered={emailUndelivered}
        resendRequested={resendRequested}
        resending={resending}
        resendCooldown={resendCooldown}
        onResend={handleResendConfirmation}
      />
    );
  }

  return (
    <div className="w-full">
      {/* Header - marges resserrees sous 820 px de haut: l'inscription
          defilait de 26 px (1024x768) a 134 px (660 de haut), regle 12. */}
      <div className="mb-6 [@media(min-height:720px)_and_(max-height:819px)]:mb-5 [@media(min-height:680px)_and_(max-height:719px)]:mb-3 [@media(max-height:679px)]:mb-2">
        <h1 className="auth-serif auth-title mb-2 text-balance">
          {isLogin ? tForm('loginTitle') : tForm('signupTitle')}
        </h1>
        <p className="text-[15px] text-[var(--secondary)]">
          {isLogin ? tForm('loginSubtitle') : tForm('signupSubtitle')}
        </p>
      </div>

      {/* Email confirmed success banner */}
      {isLogin && isConfirmed && (
        <Alert className="mb-4 rounded-lg border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-fg)]">
          <HugeiconsIcon
            icon={MailValidation01Icon}
            size={16}
            strokeWidth={1.5}
            className="h-4 w-4"
            aria-hidden="true"
          />
          <AlertDescription className="text-sm text-[var(--ok-fg)]">
            {tForm('emailConfirmedSuccess')}
          </AlertDescription>
        </Alert>
      )}

      {/* Account deleted from the app (Settings or account menu) */}
      {isLogin && isAccountDeleted && (
        <Alert className="mb-4 rounded-lg border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-fg)]">
          <AlertDescription className="text-sm text-[var(--ok-fg)]">
            {tForm('accountDeletedSuccess')}
          </AlertDescription>
        </Alert>
      )}

      {/* URL error banner (e.g. expired confirmation link) */}
      {isLogin &&
        urlError &&
        !error &&
        (() => {
          const ERROR_MESSAGES: Record<string, string> = {
            oauth_failed: tErr('oauthFailed'),
            auth_failed: tErr('authFailed'),
            session_expired: tErr('sessionExpired'),
            email_not_confirmed: tErr('emailNotConfirmedUrl'),
            access_denied: tErr('accessDenied'),
            invalid_token: tErr('invalidToken'),
            expired_link: tErr('expiredLink'),
          };
          const safeMessage = ERROR_MESSAGES[urlError] || tErr('generic');
          return (
            <Alert
              variant="destructive"
              className="mb-4 rounded-lg border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--err-fg)] [&>svg]:text-[var(--err-fg)]"
            >
              <AlertDescription className="text-sm">{safeMessage}</AlertDescription>
            </Alert>
          );
        })()}

      <AuthCard>
        {/* Google OAuth - first per design */}
        <Button
          type="button"
          variant="outline"
          onClick={() => handleOAuthLogin('google')}
          disabled={oauthLoading !== null}
          className="auth-btn-secondary"
        >
          {oauthLoading === 'google' ? (
            <HugeiconsIcon
              icon={Loading03Icon}
              size={16}
              strokeWidth={1.5}
              className="h-4 w-4 animate-spin"
              aria-hidden="true"
            />
          ) : (
            <GoogleIcon />
          )}
          <span>{tForm('google')}</span>
        </Button>

        {/* Divider */}
        <div className="relative my-5 [@media(max-height:939px)]:my-3">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-[var(--border)]" />
          </div>
          <div className="relative flex justify-center text-[13px]">
            <span className="bg-[var(--card)] px-3 text-[var(--muted)]">{tForm('divider')}</span>
          </div>
        </div>

        {/* Form */}
        <form
          method="post"
          onSubmit={handleSubmit}
          className="space-y-4 [@media(max-height:939px)]:space-y-3"
        >
          <div
            className="pointer-events-none absolute h-0 w-0 overflow-hidden opacity-0"
            aria-hidden="true"
          >
            <Input
              ref={honeypotRef}
              type="text"
              name={HONEYPOT_FIELD}
              tabIndex={-1}
              autoComplete="off"
              readOnly
              defaultValue=""
              onFocus={(e) => e.currentTarget.removeAttribute('readonly')}
            />
          </div>

          {!isLogin && (
            <div className="space-y-1.5 [@media(max-height:719px)]:space-y-1">
              <Label htmlFor="restaurant" className={labelClass}>
                {tForm('restaurantLabel')}
              </Label>
              <Input
                id="restaurant"
                type="text"
                name="restaurant"
                autoComplete="organization"
                placeholder={tForm('restaurantPlaceholder')}
                value={restaurant}
                onChange={(e) => setRestaurant(e.target.value)}
                required
                aria-required="true"
                minLength={2}
                maxLength={100}
                className={inputClass}
              />
            </div>
          )}

          <div className="space-y-1.5 [@media(max-height:719px)]:space-y-1">
            <Label htmlFor="email" className={labelClass}>
              {tForm('emailLabel')}
            </Label>
            <Input
              id="email"
              type="email"
              name="email"
              autoComplete="email"
              placeholder={tForm('emailPlaceholder')}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              aria-required="true"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'auth-form-error' : undefined}
              className={inputClass}
            />
          </div>

          <div className="space-y-1.5 [@media(max-height:719px)]:space-y-1">
            <Label htmlFor="password" className={labelClass}>
              {tForm('passwordLabel')}
            </Label>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? 'text' : 'password'}
                name="password"
                autoComplete={isLogin ? 'current-password' : 'new-password'}
                placeholder={
                  isLogin ? tForm('passwordPlaceholderLogin') : tForm('passwordPlaceholderSignup')
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                aria-required="true"
                aria-invalid={error ? true : undefined}
                aria-describedby={
                  [error ? 'auth-form-error' : null, isLogin || !password ? null : 'password-rules']
                    .filter(Boolean)
                    .join(' ') || undefined
                }
                className={`${inputClass} pr-10`}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setShowPassword(!showPassword)}
                className={cn(
                  HIT_AREA_ICON_POSITIONED,
                  'absolute right-1 top-1/2 z-10 h-8 w-8 -translate-y-1/2 text-[var(--muted)] hover:bg-transparent hover:text-[var(--fg)]',
                )}
                aria-label={showPassword ? tForm('hidePassword') : tForm('showPassword')}
                aria-pressed={showPassword}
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
              {/* Apres le champ dans le DOM (ordre de tabulation: email, mot de passe, oubli),
                  replace visuellement sur la ligne du label. */}
              {isLogin && (
                <Link
                  href="/forgot-password"
                  className={cn(
                    HIT_AREA_ROW_UP_POSITIONED,
                    'absolute bottom-full right-0 mb-0 flex h-6 items-center text-xs font-medium text-[var(--subtle)] transition-colors hover:text-[var(--fg)]',
                  )}
                >
                  {tForm('forgotPassword')}
                </Link>
              )}
            </div>

            {/* Contre-audit 4 (regle 12): une seule ligne, comme la jauge d'avant,
                qui nomme TOUTES les regles manquantes; rien tant que le champ est
                vide, pour que la page tienne sur ecran court. */}
            {!isLogin && password.length > 0 && (
              <PasswordStrengthLine id="password-rules" password={password} />
            )}
          </div>

          {error && (
            <Alert
              id="auth-form-error"
              variant="destructive"
              className="rounded-lg border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--err-fg)] [&>svg]:text-[var(--err-fg)]"
            >
              <AlertDescription className="text-sm">
                {error === 'email_not_confirmed' ? (
                  <span>
                    {tForm('emailNotConfirmed')}{' '}
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={handleResendConfirmation}
                      disabled={resending}
                      className="h-auto p-0 font-semibold underline hover:bg-transparent hover:no-underline"
                    >
                      {resending ? tForm('resendSending') : tForm('resendLink')}
                    </Button>
                  </span>
                ) : (
                  error
                )}
              </AlertDescription>
            </Alert>
          )}

          <Button
            type="submit"
            className="auth-btn-primary"
            disabled={loading || (!!turnstileSiteKey && (!cfToken || (isLogin && !captchaToken)))}
          >
            {loading ? (
              <>
                <HugeiconsIcon
                  icon={Loading03Icon}
                  size={16}
                  strokeWidth={1.5}
                  className="h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
                {isLogin ? tForm('submittingLogin') : tForm('submittingSignup')}
              </>
            ) : isLogin ? (
              tForm('submitLogin')
            ) : (
              tForm('submitSignup')
            )}
          </Button>

          {/* Sous le bouton: en mode interaction-only le widget reste invisible pour la
              plupart des visiteurs et ne s'ouvre que si Cloudflare doute. Place au-dessus,
              son apparition tardive poussait le bouton (CLS 0,12 mesure par Lighthouse). */}
          {turnstileSiteKey && (
            <>
              <SecurityCheck
                id="cf-turnstile-app"
                siteKey={turnstileSiteKey}
                token={cfToken}
                onToken={setCfToken}
                widgetRef={widgetRef}
              />
              {isLogin && (
                <SecurityCheck
                  id="cf-turnstile-auth"
                  siteKey={cleControleSupabase(turnstileSiteKey).siteKey}
                  invisible={cleControleSupabase(turnstileSiteKey).invisible}
                  token={captchaToken}
                  onToken={setCaptchaToken}
                  widgetRef={widgetAuthRef}
                  silent
                  firstDone={!!cfToken}
                />
              )}
            </>
          )}

          {/* Remplace l'ancienne ligne "14 jours gratuits": deja dit par le titre, et la
              page doit tenir sans defilement sur ecran court (regle 12). */}
          {!isLogin && (
            <p className="text-center text-[11.5px] leading-snug text-[var(--muted)]">
              {tForm.rich('termsNote', {
                terms: (chunks) => (
                  <Link href="/legal" className="auth-link">
                    {chunks}
                  </Link>
                ),
                privacy: (chunks) => (
                  <Link href="/privacy" className="auth-link">
                    {chunks}
                  </Link>
                ),
              })}
            </p>
          )}
        </form>
      </AuthCard>

      {/* Footer Link */}
      {/* Ouverte depuis l'app Atfood (?source=app): pas d'appel a l'inscription payante
          hors app (regle Apple 3.1.3(f)). */}
      {!(isLogin && fromApp) && (
        <p className="mt-6 text-center text-sm text-[var(--muted)] [@media(min-height:720px)_and_(max-height:819px)]:mt-4 [@media(min-height:680px)_and_(max-height:719px)]:mt-3 [@media(max-height:679px)]:mt-2">
          {isLogin ? tForm('noAccount') : tForm('hasAccount')}{' '}
          <Link href={isLogin ? '/signup' : '/login'} className="auth-link">
            {isLogin ? tForm('submitSignup') : tForm('submitLogin')}
          </Link>
        </p>
      )}

      {/* D1: politique et conditions joignables depuis la connexion et l'inscription.
          Sous 1024px la page defile normalement; a partir de 1024px ces liens
          vivent sur le panneau photo (AuthPhotoPanel) pour ne pas allonger la
          carte, qui ne doit pas defiler sur ecran court (regle 12). */}
      <p className="mt-3 text-center text-xs text-[var(--muted)] lg:hidden">
        {tForm.rich('legalNotice', {
          terms: (chunks) => (
            <Link href="/legal" className="auth-link">
              {chunks}
            </Link>
          ),
          privacy: (chunks) => (
            <Link href="/privacy" className="auth-link">
              {chunks}
            </Link>
          ),
        })}
      </p>
    </div>
  );
}

export { AuthForm };
