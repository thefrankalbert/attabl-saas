'use client';

import { useState, useEffect, Suspense } from 'react';
import { useForm, useWatch, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { AuthShell } from '@/components/auth/AuthShell';
import { AuthCard } from '@/components/auth/AuthCard';
import { AuthFormSkeleton } from '@/components/auth/AuthFormSkeleton';
import { createClient } from '@/lib/supabase/client';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Alert02Icon,
  CheckmarkCircle02Icon,
  Loading03Icon,
  ViewIcon,
  ViewOffIcon,
} from '@hugeicons/core-free-icons';
import { useRouter, useSearchParams } from 'next/navigation';
import { logger } from '@/lib/logger';
import {
  activationPasswordSchema,
  resetPasswordSchema,
  type ResetPasswordInput,
} from '@/lib/validations/auth.schema';
import { PasswordRulesList, usePasswordIssueText } from '@/components/auth/PasswordRules';

const inputClass =
  'auth-input placeholder:text-[var(--muted)] focus-visible:border-[var(--fg)] focus-visible:ring-[3px] focus-visible:ring-[var(--ring)] focus-visible:ring-offset-0';
const labelClass = 'text-[13.5px] font-medium text-[var(--fg)]';

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <AuthShell scene="reset">
          <ResetPasswordLoadingFallback />
        </AuthShell>
      }
    >
      <ResetPasswordContent />
    </Suspense>
  );
}

function ResetPasswordLoadingFallback() {
  return (
    <AuthCard>
      <AuthFormSkeleton />
    </AuthCard>
  );
}

function ResetPasswordContent() {
  const [showPassword, setShowPassword] = useState(false);
  const [success, setSuccess] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = useTranslations('auth.reset');
  const tForm = useTranslations('auth.form');
  const tPw = useTranslations('auth.passwordRules');
  // Client cree par la console super admin: pas d'adresse a retaper (D3). Le
  // serveur lit alors le drapeau d'activation du compte, le parametre ne decide rien.
  const activationMode = searchParams.get('activation') === '1';
  // Compte active, lu cote serveur (session + drapeau), jamais dans l'URL:
  // la personne voit QUEL compte elle active avant de choisir le mot de passe.
  const [account, setAccount] = useState<{
    maskedEmail: string;
    restaurantName: string | null;
  } | null>(null);
  // Sans le compte affiche, pas de formulaire: la personne doit voir QUEL
  // compte elle active (revue securite #636, E4). Un echec propose de reessayer.
  const [accountFailed, setAccountFailed] = useState(false);
  const [accountAttempt, setAccountAttempt] = useState(0);
  // If the URL already contains ?error=invalid_token the token is known-invalid - skip checking.
  const [checking, setChecking] = useState(searchParams.get('error') !== 'invalid_token');

  const passwordIssueText = usePasswordIssueText();
  // Le schema rend des codes pour le mot de passe (common.schema.ts): traduits
  // ici, pour que le message sous le champ soit dans la langue de l'interface.
  const resolver: Resolver<ResetPasswordInput> = async (values, context, options) => {
    const schema = activationMode ? activationPasswordSchema : resetPasswordSchema;
    const result = await zodResolver(schema)(values, context, options);
    const passwordError = result.errors.password;
    const translated = passwordIssueText(passwordError?.message);
    if (passwordError && translated) passwordError.message = translated;
    return result;
  };
  const form = useForm<ResetPasswordInput>({
    resolver,
    defaultValues: { accountEmail: '', password: '', confirmPassword: '' },
  });
  const passwordValue = useWatch({ control: form.control, name: 'password' }) ?? '';
  const confirmValue = useWatch({ control: form.control, name: 'confirmPassword' }) ?? '';

  // Detect recovery session via two mechanisms:
  // 1. Primary: PASSWORD_RECOVERY event from onAuthStateChange (client-side token in URL hash)
  // 2. Fallback: getUser() check after a short delay (server-side token already consumed by /auth/callback)
  useEffect(() => {
    const supabase = createClient();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setSessionReady(true);
        setChecking(false);
      }
    });

    // If the URL has ?error=invalid_token, checking was already initialised to false - just cleanup.
    if (searchParams.get('error') === 'invalid_token') {
      return () => subscription.unsubscribe();
    }

    // Fallback: when /auth/callback consumed the token server-side, the PASSWORD_RECOVERY
    // event never fires. Check for an active session after a short delay.
    const fallbackTimer = setTimeout(async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        setSessionReady(true);
      }
      setChecking(false);
    }, 500);

    return () => {
      subscription.unsubscribe();
      clearTimeout(fallbackTimer);
    };
  }, [searchParams]);

  useEffect(() => {
    if (!activationMode || !sessionReady) return;
    const controller = new AbortController();
    fetch('/api/activation', { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { maskedEmail?: unknown; restaurantName?: unknown } | null) => {
        if (body && typeof body.maskedEmail === 'string') {
          setAccount({
            maskedEmail: body.maskedEmail,
            restaurantName: typeof body.restaurantName === 'string' ? body.restaurantName : null,
          });
        } else {
          setAccountFailed(true);
        }
      })
      .catch((err: unknown) => {
        // Demontage: rien a afficher. Toute autre erreur ferme le formulaire.
        if (controller.signal.aborted) return;
        logger.warn('Activation: lecture du compte impossible', { error: String(err) });
        setAccountFailed(true);
      });
    return () => controller.abort();
  }, [activationMode, sessionReady, accountAttempt]);

  const retryAccount = () => {
    setAccountFailed(false);
    setAccountAttempt((n) => n + 1);
  };

  const onSubmit = async (data: ResetPasswordInput) => {
    try {
      // A-06: le serveur verifie le drapeau de mot de passe a definir et
      // l'adresse du compte (voir /api/reset-password). Le navigateur ne decide plus.
      const response = await fetch('/api/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          activationMode
            ? { password: data.password }
            : { accountEmail: data.accountEmail, password: data.password },
        ),
      });

      if (response.ok) {
        setSuccess(true);
        // Redirect to login after 3 seconds
        setTimeout(() => router.push('/login'), 3000);
        return;
      }

      const { code, pwned } = (await response.json().catch(() => ({}))) as {
        code?: string;
        pwned?: boolean;
      };
      if (code === 'EMAIL_MISMATCH') {
        // Ce lien n'est pas celui de cette personne: on coupe la session ouverte
        // par le lien (le serveur l'a deja fait) et on renvoie a la connexion.
        await createClient().auth.signOut({ scope: 'local' });
        router.push('/login?error=access_denied');
        return;
      }
      if (code === 'NO_RECOVERY') {
        setSessionReady(false);
        return;
      }
      if (code === 'MFA_REQUIRED') {
        // Compte protege par un code: on le demande, puis /auth/mfa revient ici.
        router.push(
          activationMode
            ? '/auth/mfa?next=%2Freset-password%3Factivation%3D1'
            : '/auth/mfa?next=/reset-password',
        );
        return;
      }
      if (code === 'WEAK_PASSWORD') {
        form.setError('root', { message: tPw(pwned ? 'pwned' : 'rejected') });
        return;
      }
      if (code === 'SAME_PASSWORD') {
        form.setError('root', { message: t('samePasswordError') });
        return;
      }
      logger.error('Password update failed', { code });
      form.setError('root', { message: t('genericError') });
    } catch {
      form.setError('root', { message: t('genericError') });
    }
  };

  return (
    <AuthShell scene="reset">
      <div className="w-full">
        {success ? (
          <AuthCard>
            <div className="flex flex-col items-center gap-3 py-2 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--ok-bg)]">
                <HugeiconsIcon
                  icon={CheckmarkCircle02Icon}
                  size={28}
                  strokeWidth={1.5}
                  className="h-7 w-7 text-[var(--ok-fg)]"
                  aria-hidden="true"
                />
              </div>
              <h1 className="auth-serif auth-title">{t('successTitle')}</h1>
              <p className="text-sm text-[var(--secondary)]">{t('successBody')}</p>
              <Button onClick={() => router.push('/login')} className="auth-btn-primary mt-1">
                {t('backToLoginCta')}
              </Button>
            </div>
          </AuthCard>
        ) : checking ? (
          <AuthCard>
            <AuthFormSkeleton />
          </AuthCard>
        ) : !sessionReady ? (
          <AuthCard>
            <div className="flex flex-col items-center gap-3 py-2 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--err-bg)]">
                <HugeiconsIcon
                  icon={Alert02Icon}
                  size={28}
                  strokeWidth={1.5}
                  className="h-7 w-7 text-[var(--err-fg)]"
                  aria-hidden="true"
                />
              </div>
              <h1 className="auth-serif auth-title">{t('expiredTitle')}</h1>
              <p className="text-sm text-[var(--secondary)]">{t('expiredBody')}</p>
              <Button
                onClick={() => router.push('/forgot-password')}
                className="auth-btn-primary mt-1"
              >
                {t('requestNewLink')}
              </Button>
            </div>
          </AuthCard>
        ) : activationMode && !account ? (
          accountFailed ? (
            <AuthCard>
              <div className="flex flex-col items-center gap-3 py-2 text-center">
                <h1 className="auth-serif auth-title">{t('activationAccountErrorTitle')}</h1>
                <p className="text-sm text-[var(--secondary)]">{t('activationAccountErrorBody')}</p>
                <Button onClick={retryAccount} className="auth-btn-primary mt-1">
                  {t('activationAccountRetry')}
                </Button>
              </div>
            </AuthCard>
          ) : (
            <AuthCard>
              <AuthFormSkeleton />
            </AuthCard>
          )
        ) : (
          <>
            <div className="mb-6">
              <h1 className="auth-serif auth-title mb-2">
                {activationMode ? t('activationTitle') : t('title')}
              </h1>
              <p className="text-[15px] text-[var(--secondary)]">
                {activationMode ? t('activationSubtitle') : t('subtitle')}
              </p>
              {activationMode && account && (
                <p className="mt-3 break-words text-sm text-[var(--secondary)]">
                  {account.restaurantName
                    ? t('activationAccount', {
                        email: account.maskedEmail,
                        restaurant: account.restaurantName,
                      })
                    : t('activationAccountNoRestaurant', { email: account.maskedEmail })}{' '}
                  {t('activationNotYou')}
                </p>
              )}
            </div>

            <AuthCard>
              {form.formState.errors.root && (
                <Alert
                  variant="destructive"
                  className="mb-4 rounded-lg border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--err-fg)] [&>svg]:text-[var(--err-fg)]"
                >
                  <AlertDescription className="text-sm">
                    {form.formState.errors.root.message}
                  </AlertDescription>
                </Alert>
              )}

              <Form {...form}>
                <form method="post" onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                  {!activationMode && (
                    <FormField
                      control={form.control}
                      name="accountEmail"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className={labelClass}>{t('accountEmailLabel')}</FormLabel>
                          <FormControl>
                            <Input
                              type="email"
                              autoComplete="email"
                              placeholder={t('accountEmailPlaceholder')}
                              className={inputClass}
                              {...field}
                            />
                          </FormControl>
                          <p className="text-xs text-[var(--muted)]">{t('accountEmailHint')}</p>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}

                  <FormField
                    control={form.control}
                    name="password"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className={labelClass}>{t('newPasswordLabel')}</FormLabel>
                        <div className="relative">
                          <FormControl>
                            <Input
                              type={showPassword ? 'text' : 'password'}
                              autoComplete="new-password"
                              placeholder={t('newPasswordPlaceholder')}
                              className={`${inputClass} pr-10`}
                              {...field}
                            />
                          </FormControl>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={
                              showPassword ? tForm('hidePassword') : tForm('showPassword')
                            }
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
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="confirmPassword"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className={labelClass}>{t('confirmPasswordLabel')}</FormLabel>
                        <FormControl>
                          <Input
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            placeholder={t('confirmPasswordPlaceholder')}
                            className={inputClass}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* Les cinq regles, cochees au fil de la saisie, puis la confirmation. */}
                  <div className="space-y-1">
                    <PasswordRulesList password={passwordValue} />
                    <p
                      className={`text-[11.5px] ${
                        passwordValue === confirmValue && confirmValue.length > 0
                          ? 'text-[var(--ok-fg)]'
                          : 'text-[var(--muted)]'
                      }`}
                    >
                      {t('strengthMatch')}
                    </p>
                  </div>

                  <Button
                    type="submit"
                    disabled={form.formState.isSubmitting}
                    className="auth-btn-primary"
                  >
                    {form.formState.isSubmitting ? (
                      <HugeiconsIcon
                        icon={Loading03Icon}
                        size={16}
                        strokeWidth={1.5}
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : null}
                    {activationMode ? t('activationSubmit') : t('submit')}
                  </Button>
                </form>
              </Form>
            </AuthCard>
          </>
        )}
      </div>
    </AuthShell>
  );
}
