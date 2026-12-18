'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
import { CenteredSkeleton } from '@/components/shared/CenteredSkeleton';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AuthFrame } from '@/components/auth/AuthFrame';
import { useTranslations } from 'next-intl';
import { EmailInviteForm } from '@/components/auth/invite/EmailInviteForm';
import { LinkInviteFlow, type LinkInviteInfo } from '@/components/auth/invite/LinkInviteFlow';

type Phase =
  | { kind: 'loading' }
  | { kind: 'invalid' }
  | { kind: 'expired' }
  // Retour de Google dont l'invitation n'existe plus (audit PR #550 M1).
  | { kind: 'googleGone' }
  | { kind: 'email'; token: string; firstName?: string | null }
  | { kind: 'link'; token: string | null; info: LinkInviteInfo; fromGoogle: boolean };

interface ValidateResponse {
  canal?: 'email' | 'lien';
  firstName?: string | null;
  postes?: string[];
  restaurant?: { name?: string; logoUrl?: string | null };
  sessionEmail?: string | null;
}

/**
 * Ancien lien e-mail (`?token=`, d'avant le lot 4) : sa VALEUR n'est jamais lue
 * (PR C), le parametre est seulement retire de la barre d'adresse et de
 * l'historique (audit PR #570 I2). Vrai s'il etait present : la page annonce
 * alors un lien expire (ces liens vivaient 24 h), pas un lien invalide.
 */
function dropLegacyTokenParam(): boolean {
  const params = new URLSearchParams(window.location.search);
  if (!params.has('token')) return false;
  params.delete('token');
  const query = params.toString();
  window.history.replaceState(
    window.history.state,
    '',
    window.location.pathname + (query ? `?${query}` : '') + window.location.hash,
  );
  return true;
}

/**
 * Jeton de la page (lot 4, constat M1) : le FRAGMENT `#t=` (jamais envoye a un
 * serveur), efface aussitot de la barre d'adresse. Le repli `?token=` des
 * e-mails d'avant le lot 4 est retire (PR C) : ces liens ont expire.
 */
function takeTokenFromLocation(): string | null {
  const fromHash = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('t');
  if (fromHash) {
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname + window.location.search,
    );
    return fromHash;
  }
  return null;
}

// --- Aiguillage : invitation par e-mail ou par lien WhatsApp ---
function AcceptInviteRouter() {
  const searchParams = useSearchParams();
  const t = useTranslations('auth.invite');
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  // Lu UNE fois: le fragment est efface des sa lecture, un second passage de
  // l'effet (mode strict) ne le retrouverait plus.
  const tokenRef = useRef<string | null | undefined>(undefined);
  // Ancien lien `?token=` vu a l'arrivee (lu une fois, comme le fragment).
  const legacyLinkRef = useRef<boolean | undefined>(undefined);
  // Le nettoyage apres un retour de Google sans invitation ne part qu'UNE fois.
  const googleCleanupDone = useRef(false);

  // Validate token on mount via the read-only endpoint. It never creates an
  // account and uses a separate fail-open, token-keyed limiter, so loading or
  // refreshing the page can never exhaust the acceptance retry budget.
  useEffect(() => {
    let cancelled = false;
    if (tokenRef.current === undefined) tokenRef.current = takeTokenFromLocation();
    if (legacyLinkRef.current === undefined) legacyLinkRef.current = dropLegacyTokenParam();
    const token = tokenRef.current;
    const legacyLink = legacyLinkRef.current;
    // Retour de Google : pas de jeton, l'invitation est relue par le cookie signe.
    const fromGoogle = searchParams.get('suite') === 'google';

    async function validate() {
      if (!token && !fromGoogle) {
        setPhase({ kind: legacyLink ? 'expired' : 'invalid' });
        return;
      }
      try {
        const res = await fetch('/api/invitations/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(token ? { token } : {}),
        });
        if (cancelled) return;
        if (fromGoogle && !token && (res.status === 404 || res.status === 410)) {
          // Retour de Google, mais l'invitation a expire, ete annulee, remplacee
          // ou consommee pendant la connexion : sans issue, chaque connexion
          // Google repasserait ici pendant 15 minutes. On efface le cookie, on
          // ferme la session et on supprime le compte neuf (sous les conditions
          // du serveur), puis on l'explique (audit PR #550 M1).
          if (!googleCleanupDone.current) {
            googleCleanupDone.current = true;
            await fetch('/api/invitations/accept-link', { method: 'DELETE' }).catch(
              () => undefined,
            );
          }
          if (!cancelled) setPhase({ kind: 'googleGone' });
          return;
        }
        if (res.status === 410) {
          setPhase({ kind: 'expired' });
          return;
        }
        if (res.status === 400 || res.status === 404) {
          // Lien errone, deja utilise ou annule (audit 2026-11-10, C-037).
          setPhase({ kind: 'invalid' });
          return;
        }
        const data = (await res.json().catch(() => ({}))) as ValidateResponse;
        if (cancelled) return;
        if (data.canal === 'lien') {
          setPhase({
            kind: 'link',
            token,
            fromGoogle,
            info: {
              firstName: data.firstName ?? null,
              postes: data.postes ?? [],
              restaurant: {
                name: data.restaurant?.name ?? '',
                logoUrl: data.restaurant?.logoUrl ?? null,
              },
              sessionEmail: data.sessionEmail ?? null,
            },
          });
          return;
        }
        // Un 429 ou un 500 ne dit rien du lien: le formulaire laisse l'envoi trancher.
        if (token) setPhase({ kind: 'email', token, firstName: data.firstName });
        else setPhase({ kind: 'invalid' });
      } catch {
        // Network error - let the actual submit handle it
        if (!cancelled) setPhase(token ? { kind: 'email', token } : { kind: 'invalid' });
      }
    }
    void validate();
    return () => {
      cancelled = true;
    };
  }, [searchParams]);

  if (phase.kind === 'loading') {
    return <CenteredSkeleton />;
  }

  if (phase.kind === 'invalid' || phase.kind === 'expired' || phase.kind === 'googleGone') {
    return (
      <div className="w-full">
        <h1 className="sr-only">{t('srTitle')}</h1>
        <div>
          <Alert
            variant="destructive"
            className="rounded-lg border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--err-fg)]"
          >
            <AlertDescription className="text-sm">
              {phase.kind === 'googleGone'
                ? t('googleLinkGone')
                : phase.kind === 'expired'
                  ? t('expiredLink')
                  : t('invalidLink')}
            </AlertDescription>
          </Alert>
          <p className="mt-6 text-center text-sm text-[var(--secondary)]">
            <Link href="/login" className="auth-link">
              {t('backToLogin')}
            </Link>
          </p>
        </div>
      </div>
    );
  }

  if (phase.kind === 'link') {
    return <LinkInviteFlow token={phase.token} info={phase.info} fromGoogle={phase.fromGoogle} />;
  }

  return <EmailInviteForm token={phase.token} firstName={phase.firstName} />;
}

// --- Main Page ---
export default function AcceptInvitePage() {
  return (
    // Meme cadre photo que les pages de connexion (AuthFrame). Le conteneur
    // `h-full overflow-y-auto` est le seul qui defile sous 1024px (regle 08).
    <div className="h-full overflow-y-auto">
      <AuthFrame scene="invite">
        <Suspense
          fallback={
            <div className="p-8">
              <CenteredSkeleton />
            </div>
          }
        >
          <AcceptInviteRouter />
        </Suspense>
      </AuthFrame>
    </div>
  );
}
