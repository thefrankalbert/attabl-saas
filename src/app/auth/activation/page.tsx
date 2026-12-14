'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AuthShell } from '@/components/auth/AuthShell';
import { AuthCard } from '@/components/auth/AuthCard';
import { AuthFormSkeleton } from '@/components/auth/AuthFormSkeleton';

type Phase =
  | { kind: 'loading' }
  | { kind: 'ready'; token: string }
  | { kind: 'submitting'; token: string }
  | { kind: 'invalid' }
  | { kind: 'alreadyActive' }
  | { kind: 'otherSession' }
  | { kind: 'error'; token: string };

/**
 * Jeton du FRAGMENT `#t=` (jamais envoye a un serveur), efface aussitot de la
 * barre d'adresse et de l'historique. Meme forme que l'invitation d'equipe.
 */
function takeTokenFromLocation(): string | null {
  const token = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('t');
  if (token) {
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname + window.location.search,
    );
  }
  return token;
}

/**
 * Activation d'un client cree par la console super admin. L'ouverture de la
 * page ne consomme rien (un antivirus d'e-mail qui ouvre le lien ne le grille
 * pas): seul le bouton "Continuer" envoie le jeton au serveur.
 */
export default function ActivationPage() {
  const t = useTranslations('auth.activation');
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  // Lu UNE fois: le fragment est efface des sa lecture (mode strict).
  const tokenRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (tokenRef.current === undefined) tokenRef.current = takeTokenFromLocation();
    const token = tokenRef.current;
    setPhase(token ? { kind: 'ready', token } : { kind: 'invalid' });
  }, []);

  async function activate(token: string) {
    setPhase({ kind: 'submitting', token });
    try {
      const res = await fetch('/api/activation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const data = (await res.json().catch(() => ({}))) as { next?: string; code?: string };
      if (res.ok && data.next) {
        router.push(data.next);
        return;
      }
      if (data.code === 'DEJA_ACTIVE') setPhase({ kind: 'alreadyActive' });
      else if (data.code === 'AUTRE_SESSION') setPhase({ kind: 'otherSession' });
      else if (data.code === 'LIEN_INVALIDE' || data.code === 'LIEN_REMPLACE')
        setPhase({ kind: 'invalid' });
      else setPhase({ kind: 'error', token });
    } catch {
      setPhase({ kind: 'error', token });
    }
  }

  return (
    <AuthShell scene="invite">
      <div className="w-full">
        {phase.kind === 'loading' ? (
          <AuthCard>
            <AuthFormSkeleton />
          </AuthCard>
        ) : phase.kind === 'otherSession' ? (
          <AuthCard>
            <h1 className="auth-serif auth-title mb-4">{t('otherSessionTitle')}</h1>
            <Alert
              variant="destructive"
              className="rounded-lg border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--err-fg)]"
            >
              <AlertDescription className="text-sm">{t('otherSessionBody')}</AlertDescription>
            </Alert>
          </AuthCard>
        ) : phase.kind === 'invalid' || phase.kind === 'alreadyActive' ? (
          <AuthCard>
            <h1 className="auth-serif auth-title mb-4">
              {phase.kind === 'invalid' ? t('invalidTitle') : t('alreadyActiveTitle')}
            </h1>
            <Alert
              variant="destructive"
              className="rounded-lg border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--err-fg)]"
            >
              <AlertDescription className="text-sm">
                {phase.kind === 'invalid' ? t('invalidBody') : t('alreadyActiveBody')}
              </AlertDescription>
            </Alert>
            <p className="mt-6 text-center text-sm text-[var(--secondary)]">
              {phase.kind === 'alreadyActive' ? (
                <Link href="/forgot-password" className="auth-link">
                  {t('forgotPassword')}
                </Link>
              ) : (
                <Link href="/login" className="auth-link">
                  {t('backToLogin')}
                </Link>
              )}
            </p>
          </AuthCard>
        ) : (
          <>
            <div className="mb-6">
              <h1 className="auth-serif auth-title mb-2">{t('title')}</h1>
              <p className="text-[15px] text-[var(--secondary)]">{t('subtitle')}</p>
            </div>
            <AuthCard>
              {phase.kind === 'error' && (
                <Alert
                  variant="destructive"
                  className="mb-4 rounded-lg border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--err-fg)]"
                >
                  <AlertDescription className="text-sm">{t('genericError')}</AlertDescription>
                </Alert>
              )}
              <Button
                type="button"
                className="auth-btn-primary"
                disabled={phase.kind === 'submitting'}
                onClick={() => activate(phase.token)}
              >
                {phase.kind === 'submitting' ? (
                  <HugeiconsIcon
                    icon={Loading03Icon}
                    size={16}
                    strokeWidth={1.5}
                    className="h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                ) : null}
                {t('continue')}
              </Button>
            </AuthCard>
          </>
        )}
      </div>
    </AuthShell>
  );
}
