'use client';

import { PASSWORD_RESET_REQUIRED_CODE } from '@/lib/auth/password-step';
import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { CenteredSkeleton } from '@/components/shared/CenteredSkeleton';
import { Button } from '@/components/ui/button';
import { CheckoutView } from '@/components/checkout/CheckoutView';
import { logger } from '@/lib/logger';
import type { SubscriptionPlan, BillingInterval } from '@/types/billing';

type SelfServicePlan = Exclude<SubscriptionPlan, 'enterprise'>;

const VALID_PLANS: SelfServicePlan[] = ['starter', 'pro', 'business'];
const VALID_INTERVALS: BillingInterval[] = ['monthly', 'yearly'];

function isValidPlan(value: string | null): value is SelfServicePlan {
  return VALID_PLANS.includes(value as SelfServicePlan);
}

function isValidInterval(value: string | null): value is BillingInterval {
  return VALID_INTERVALS.includes(value as BillingInterval);
}

/** Adresse de cette page pour un plan, une periode et un restaurant donnes. */
function checkoutUrl(plan: SelfServicePlan, interval: BillingInterval, tenantSlug: string | null) {
  return `/checkout?plan=${plan}&interval=${interval}${
    tenantSlug ? `&tenant=${encodeURIComponent(tenantSlug)}` : ''
  }`;
}

/** Ce que la page sait d'un refus: le code stable de l'API, et l'attente annoncee. */
interface CheckoutFailure {
  code: string | null;
  /** Secondes avant un nouvel essai (en-tete Retry-After), quand l'API la donne. */
  retryAfter: number | null;
}

/** Codes dont la cause peut passer d'elle-meme: un nouvel essai a un sens. */
const RETRYABLE_CODES = new Set(['RATE_LIMITED', 'SUBSCRIPTION_CHECK_FAILED']);

/**
 * Codes de l'API qui ont leur propre explication. Tout autre code (ou aucun)
 * garde le texte generique: on n'invente pas de cause.
 */
const KNOWN_CODES = {
  RATE_LIMITED: 'rateLimited',
  EXISTING_SUBSCRIPTION: 'existing',
  MANUAL_SUBSCRIPTION_ACTIVE: 'manualActive',
  NOT_OWNER: 'notOwner',
  MFA_REQUIRED: 'mfa',
  TENANT_SUSPENDED: 'suspended',
  NO_ACCESS: 'noAccess',
  TENANT_AMBIGU: 'ambiguous',
  NOT_FOUND: 'notFound',
  SUBSCRIPTION_CHECK_FAILED: 'checkFailed',
  CARD_PAYMENT_UNAVAILABLE: 'cardClosed',
} as const;

type KnownCode = keyof typeof KNOWN_CODES;

function isKnownCode(code: string | null): code is KnownCode {
  return code !== null && Object.prototype.hasOwnProperty.call(KNOWN_CODES, code);
}

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number.parseInt(value, 10);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

/**
 * Le paiement n'a pas pu se charger: on dit POURQUOI quand l'API le sait (limite
 * d'essais, abonnement deja actif, droits...), sinon le texte generique. Un
 * bouton "Reessayer" seulement quand reessayer peut changer quelque chose.
 */
function CheckoutError({
  failure = null,
  tenantSlug = null,
  returnUrl = null,
  onRetry,
}: {
  failure?: CheckoutFailure | null;
  tenantSlug?: string | null;
  /** Adresse de cette page, pour y revenir apres le code de double authentification. */
  returnUrl?: string | null;
  onRetry?: () => void;
}) {
  const t = useTranslations('checkout');
  const tErrors = useTranslations('errors');
  const code = failure?.code ?? null;
  const known = isKnownCode(code) ? KNOWN_CODES[code] : null;

  let title = t('page.errorTitle');
  let description = t('page.errorDescription');
  let detail: string | null = null;
  if (known) {
    title = t(`page.errors.${known}Title`);
    description = known === 'mfa' ? tErrors('mfaRequired') : t(`page.errors.${known}Description`);
  }
  if (known === 'rateLimited' && failure?.retryAfter) {
    detail = t('page.errors.rateLimitedWait', {
      minutes: Math.max(1, Math.ceil(failure.retryAfter / 60)),
    });
  }

  // Inconnu (ou erreur reseau): reessayer peut suffire. Refus explicite (droits,
  // abonnement deja actif...): reessayer redonnerait le meme refus.
  const canRetry = Boolean(onRetry) && (known === null || RETRYABLE_CODES.has(code ?? ''));

  return (
    <div className="fixed inset-0 flex flex-col items-center justify-center gap-3 bg-white px-5 text-center">
      <h2 className="text-lg font-semibold text-zinc-900">{title}</h2>
      <p className="max-w-xs text-sm text-zinc-600">{description}</p>
      {detail ? <p className="max-w-xs text-sm text-zinc-600">{detail}</p> : null}
      <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
        {canRetry ? (
          <Button onClick={onRetry} className="h-11 px-5">
            {t('page.errors.retry')}
          </Button>
        ) : null}
        {known === 'existing' && tenantSlug ? (
          <Button asChild className="h-11 px-5">
            <Link href={`/sites/${encodeURIComponent(tenantSlug)}/admin/subscription`}>
              {t('page.errors.existingCta')}
            </Link>
          </Button>
        ) : null}
        {known === 'mfa' && returnUrl ? (
          <Button asChild className="h-11 px-5">
            <Link href={`/auth/mfa?next=${encodeURIComponent(returnUrl)}`}>
              {t('page.errors.mfaCta')}
            </Link>
          </Button>
        ) : null}
        {/* L'ecran reste clair (fond blanc force): sans ces couleurs, le theme
            sombre rendait "Retour" presque invisible (bordure et texte sombres). */}
        <Button
          variant="outline"
          onClick={() => window.history.back()}
          className="h-11 border-zinc-200 bg-white px-5 text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900"
        >
          {t('page.back')}
        </Button>
      </div>
    </div>
  );
}

interface SessionResponse {
  status: number;
  ok: boolean;
  retryAfter: string | null;
  data: { clientSecret?: string; timeZone?: string; error?: unknown; code?: unknown };
}

function CheckoutWithPlan({
  plan,
  interval,
  tenantSlug,
}: {
  plan: SelfServicePlan;
  interval: BillingInterval;
  /** Restaurant a abonner. L'API verifie l'appartenance et le role. */
  tenantSlug: string | null;
}) {
  const router = useRouter();

  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [timeZone, setTimeZone] = useState<string>();
  const [error, setError] = useState<CheckoutFailure | null>(null);
  const [loading, setLoading] = useState(true);
  // Chaque "Reessayer" change la cle de demande: sans cela, la promesse deja
  // rejouee (meme plan, meme periode) rendrait le meme refus sans rappeler l'API.
  const [attempt, setAttempt] = useState(0);
  // Une seule demande de session par jeu de parametres. Chaque creation ferme
  // les sessions ouvertes du restaurant (anti double paiement): deux demandes
  // concurrentes (double rendu de React en developpement, re-execution de
  // l'effet) pouvaient fermer celle que la page affiche, et le formulaire
  // restait bloque en chargement.
  const inflight = useRef<{ key: string; promise: Promise<SessionResponse> } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const key = `${plan}|${interval}|${tenantSlug ?? ''}|${attempt}`;
    if (inflight.current?.key !== key) {
      inflight.current = {
        key,
        promise: fetch('/api/create-embedded-checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            plan,
            billingInterval: interval,
            ...(tenantSlug ? { tenantSlug } : {}),
          }),
        }).then(async (r) => ({
          status: r.status,
          ok: r.ok,
          retryAfter: r.headers.get('Retry-After'),
          data: await r.json(),
        })),
      };
    }
    const request = inflight.current.promise;

    async function fetchClientSecret() {
      try {
        const res = await request;

        if (cancelled) return;

        const data = res.data;

        if (res.status === 401) {
          const returnUrl = checkoutUrl(plan, interval, tenantSlug);
          router.replace(`/login?redirect=${encodeURIComponent(returnUrl)}`);
          return;
        }

        if (data.code === PASSWORD_RESET_REQUIRED_CODE) {
          router.replace('/reset-password');
          return;
        }

        if (!res.ok) {
          setError({
            code: typeof data.code === 'string' ? data.code : null,
            retryAfter: parseRetryAfter(res.retryAfter),
          });
          return;
        }

        setTimeZone(data.timeZone);
        setClientSecret(typeof data.clientSecret === 'string' ? data.clientSecret : null);
      } catch (err) {
        if (cancelled) return;
        logger.error('Embedded checkout fetch error', err);
        setError({ code: null, retryAfter: null });
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchClientSecret();
    return () => {
      cancelled = true;
    };
  }, [plan, interval, tenantSlug, router, attempt]);

  if (loading) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-white">
        <CenteredSkeleton className="text-zinc-400" />
      </div>
    );
  }

  if (error || !clientSecret) {
    return (
      <CheckoutError
        failure={error}
        tenantSlug={tenantSlug}
        returnUrl={checkoutUrl(plan, interval, tenantSlug)}
        onRetry={() => {
          setError(null);
          setLoading(true);
          setAttempt((n) => n + 1);
        }}
      />
    );
  }

  // Changer de periode recharge l'URL: une nouvelle session est creee (le
  // serveur ferme l'ancienne) et le formulaire repart de zero grace a la cle.
  const changeInterval = (next: BillingInterval) => {
    router.replace(checkoutUrl(plan, next, tenantSlug));
  };

  return (
    <CheckoutView
      key={clientSecret}
      clientSecret={clientSecret}
      timeZone={timeZone}
      plan={plan}
      interval={interval}
      onIntervalChange={changeInterval}
    />
  );
}

function CheckoutContent() {
  const searchParams = useSearchParams();

  const planParam = searchParams.get('plan');
  const intervalParam = searchParams.get('interval');
  const tenantParam = searchParams.get('tenant');

  const plan = isValidPlan(planParam) ? planParam : null;
  const interval = isValidInterval(intervalParam) ? intervalParam : 'monthly';

  if (!plan) {
    return <CheckoutError />;
  }

  return <CheckoutWithPlan plan={plan} interval={interval} tenantSlug={tenantParam} />;
}

export default function CheckoutPage() {
  const t = useTranslations('checkout');

  return (
    <Suspense
      fallback={
        <div className="fixed inset-0 flex items-center justify-center bg-white">
          <CenteredSkeleton className="text-zinc-400" />
        </div>
      }
    >
      <title>{t('page.title')}</title>
      <CheckoutContent />
    </Suspense>
  );
}
