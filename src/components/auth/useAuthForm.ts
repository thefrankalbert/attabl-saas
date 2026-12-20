'use client';

import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import type { TurnstileInstance } from '@marsidev/react-turnstile';
import { createClient } from '@/lib/supabase/client';
import { useSearchParams } from 'next/navigation';
import { logger } from '@/lib/logger';
import { HONEYPOT_FIELD } from '@/lib/honeypot';
import { RefusAttendu, erreurDeReponse } from '@/lib/auth/refus-attendu';
import { prepareLogoutInBrowser } from '@/lib/offline/browser-logout-cleanup';
import { resolvePostLoginRedirect } from '@/lib/auth/post-login-redirect';
import { usePasswordIssueText } from './PasswordRules';
import { passwordIssueMessage } from '@/lib/validations/password-rules';

type AuthMode = 'login' | 'signup';

export function useAuthForm(mode: AuthMode) {
  const tErr = useTranslations('auth.errors');
  // Les refus du mot de passe arrivent en codes (common.schema.ts): traduits ici.
  const passwordIssueText = usePasswordIssueText();

  const searchParams = useSearchParams();
  const urlEmail = searchParams.get('email') || '';
  const isConfirmed = searchParams.get('confirmed') === 'true';
  const isAccountDeleted = searchParams.get('deleted') === 'true';
  const fromApp = searchParams.get('source') === 'app';

  // Compte supprime depuis l'application: rien de local ne doit survivre sur
  // cet appareil (caches de lecture). L'action a redirige ici cote serveur,
  // c'est donc ici que le nettoyage se fait.
  useEffect(() => {
    if (!isAccountDeleted) return;
    prepareLogoutInBrowser({ force: true }).catch((err: unknown) => {
      logger.warn('Nettoyage local après suppression de compte incomplet', { err });
    });
  }, [isAccountDeleted]);
  const urlError = searchParams.get('error') || '';

  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<'google' | null>(null);
  const [error, setError] = useState('');
  const [email, setEmail] = useState(urlEmail);
  const [password, setPassword] = useState('');
  const [restaurant, setRestaurant] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [confirmationSent, setConfirmationSent] = useState(false);
  const [emailUndelivered, setEmailUndelivered] = useState(false);
  const [resendRequested, setResendRequested] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const cooldownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const honeypotRef = useRef<HTMLInputElement>(null);
  const [cfToken, setCfToken] = useState('');
  // Second jeton, distinct du premier: l'application valide `cfToken`, le serveur
  // Auth recoit `captchaToken`. Un jeton Turnstile ne sert qu'une fois.
  const [captchaToken, setCaptchaToken] = useState('');
  const widgetRef = useRef<TurnstileInstance | undefined>(undefined);
  const widgetAuthRef = useRef<TurnstileInstance | undefined>(undefined);
  const turnstileSiteKey = useMemo(() => process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '', []);

  useEffect(() => {
    return () => {
      if (cooldownRef.current) clearInterval(cooldownRef.current);
    };
  }, []);

  const supabase = createClient();

  const handleOAuthLogin = async (provider: 'google') => {
    setOauthLoading(provider);
    setError('');

    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: `${process.env.NEXT_PUBLIC_APP_URL || window.location.origin}/auth/callback`,
        },
      });

      if (error) throw error;
    } catch (err) {
      logger.error('OAuth login failed', err);
      setError(tErr('oauthGeneric'));
      setOauthLoading(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    // Les jetons ne sont brules que si une requete est partie: un simple refus de
    // validation cote client n'appelle pas un nouveau defi.
    let requeteEnvoyee = false;

    try {
      if (mode === 'signup') {
        const trimmedRestaurant = restaurant.trim();
        if (trimmedRestaurant.length < 2) {
          setError(tErr('restaurantNameRequired'));
          setLoading(false);
          return;
        }

        // Contre-audit 4: plus de bulle native du navigateur (dans sa langue a
        // lui); l'envoi est bloque ici, avec la phrase traduite qui nomme tout
        // ce qui manque. Memes regles que le serveur.
        const passwordIssue = passwordIssueMessage(password);
        if (passwordIssue) {
          setError(passwordIssueText(passwordIssue) ?? tErr('signupGeneric'));
          setLoading(false);
          return;
        }

        const hpValue = honeypotRef.current?.value?.trim() ?? '';
        const signupBody: Record<string, string> = {
          restaurantName: trimmedRestaurant,
          email,
          password,
          plan: 'starter',
          cfToken,
        };
        if (hpValue) signupBody[HONEYPOT_FIELD] = hpValue;

        requeteEnvoyee = true;
        const response = await fetch('/api/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(signupBody),
        });

        const data = (await response.json()) as {
          error?: string;
          code?: string;
          emailDelivered?: boolean;
        };

        if (!response.ok) {
          const apiError =
            data.code === 'RESTAURANT_NAME_TAKEN'
              ? tErr('restaurantNameTaken')
              : data.code === 'CAPTCHA_FAILED'
                ? tErr('captchaFailed')
                : typeof data.error === 'string' && data.error.length > 0
                  ? (passwordIssueText(data.error) ?? data.error)
                  : tErr('signupGeneric');
          throw erreurDeReponse(apiError, response.status);
        }

        // Account created - show confirmation message. If the backend could not
        // hand the email off to any provider, warn the user explicitly instead
        // of silently telling them to check an inbox that will never receive it.
        setEmailUndelivered(data.emailDelivered === false);
        setConfirmationSent(true);
      } else {
        // Login flow - server-side with rate limiting
        requeteEnvoyee = true;
        const response = await fetch('/api/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email,
            password,
            [HONEYPOT_FIELD]: honeypotRef.current?.value ?? '',
            cfToken,
            captchaToken,
          }),
        });

        const data = (await response.json()) as {
          error?: string;
          code?: string;
          redirect?: string;
          mfaRequired?: boolean;
        };

        if (!response.ok) {
          if (data.code === 'email_not_confirmed') {
            throw erreurDeReponse('Email not confirmed', response.status);
          }
          throw erreurDeReponse(data.error || tErr('loginGeneric'), response.status);
        }

        // Destination du serveur, ou la page demandee avant la connexion
        // (`?redirect=`) si elle est interne et coherente avec ce compte.
        // Compte en double authentification: le code d'abord, la destination
        // ensuite (gardee dans `next`).
        const destination = resolvePostLoginRedirect(
          data.redirect || '/admin/tenants',
          searchParams.get('redirect'),
        );
        window.location.href = data.mfaRequired
          ? `/auth/mfa?next=${encodeURIComponent(destination)}`
          : destination;
      }
    } catch (err) {
      // Un refus 4xx (mot de passe faux, limite atteinte, champ invalide) est un
      // cas normal: journal info sans donnee personnelle, pas d'erreur Sentry.
      if (err instanceof RefusAttendu) {
        logger.info('Auth form submit refused', { mode, status: err.status });
      } else {
        logger.error('Auth form submit failed', err);
      }
      const errorMessage = err instanceof Error ? err.message : 'Erreur inconnue';
      // The 'Email not confirmed' path re-throws with that literal string
      // (line 125). All other errors come pre-translated from /api/login or
      // /api/signup (rate limiting, validation, invalid credentials). No
      // longer match the Supabase English message - that was dead code
      // since the client never sees raw Supabase errors.
      if (errorMessage === 'Email not confirmed') {
        setError('email_not_confirmed');
      } else {
        setError(errorMessage);
      }
    } finally {
      setLoading(false);
      // Les jetons sont consommes par cette requete, reussie ou non: les deux
      // controles repartent a zero pour que l'essai suivant en ait de neufs.
      if (requeteEnvoyee) {
        setCfToken('');
        setCaptchaToken('');
        widgetRef.current?.reset();
        widgetAuthRef.current?.reset();
      }
    }
  };

  const isLogin = mode === 'login';

  const handleResendConfirmation = useCallback(async () => {
    if (resending || !email || resendCooldown > 0) return;
    setResending(true);
    try {
      const response = await fetch('/api/resend-confirmation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (!response.ok) {
        const data = await response.json();
        throw erreurDeReponse(data.error || tErr('resendGeneric'), response.status);
      }
      // The server answers the same way whatever happened (it never says
      // whether an account exists): the screen can only say a new email was
      // requested, never that it was delivered.
      setResendRequested(true);
      // Start 60s cooldown
      setResendCooldown(60);
      cooldownRef.current = setInterval(() => {
        setResendCooldown((prev) => {
          if (prev <= 1) {
            if (cooldownRef.current) clearInterval(cooldownRef.current);
            cooldownRef.current = null;
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } catch (err) {
      if (err instanceof RefusAttendu) {
        logger.info('Resend confirmation refused', { status: err.status });
      } else {
        logger.error('Failed to resend confirmation', err);
      }
    } finally {
      setResending(false);
    }
  }, [email, resending, resendCooldown, tErr]);

  return {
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
  };
}
