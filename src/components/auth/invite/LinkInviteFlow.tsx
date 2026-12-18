'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { HugeiconsIcon } from '@hugeicons/react';
import { CheckmarkCircle02Icon, Loading03Icon, Mail01Icon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { getPostesConfig } from '@/lib/role-config';
import { MFA_RETURN_URL, useLinkInvite } from './useLinkInvite';

export interface LinkInviteInfo {
  firstName: string | null;
  postes: string[];
  restaurant: { name: string; logoUrl: string | null };
  sessionEmail: string | null;
}

interface LinkInviteFlowProps {
  /** Jeton du fragment `#t=` ; nul au retour de Google (cookie signe). */
  token: string | null;
  info: LinkInviteInfo;
  /** Retour de Google (`?suite=google`) : "Annuler" supprime le compte neuf. */
  fromGoogle: boolean;
}

const INPUT_CLASS =
  'auth-input placeholder:text-[var(--muted)] focus-visible:border-[var(--fg)] focus-visible:ring-[3px] focus-visible:ring-[var(--ring)] focus-visible:ring-offset-0';
const ERROR_ALERT_CLASS =
  'rounded-lg border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--err-fg)]';

/**
 * Invitation par LIEN (WhatsApp), lot 4, conception A.2 a A.5.
 *
 * Sans session : "Continuer avec Google" ou "Recevoir mon acces par e-mail".
 * Avec une session (deja connecte, ou retour de Google) : "Connecte en tant
 * que X. Ce n'est pas vous ? Se deconnecter", puis "Rejoindre" sur clic
 * explicite. Rien n'est jamais accepte sans ce clic.
 */
export function LinkInviteFlow({ token, info, fromGoogle }: LinkInviteFlowProps) {
  const t = useTranslations('auth.invite');
  // La redirection differee est annulee si l'ecran est demonte avant (audit PR #550 F3).
  const redirectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (redirectTimer.current) clearTimeout(redirectTimer.current);
    },
    [],
  );
  const tl = useTranslations('auth.invite.link');
  const tUsers = useTranslations('users');
  const flow = useLinkInvite();

  const [sessionEmail, setSessionEmail] = useState(info.sessionEmail);
  const [view, setView] = useState<'choose' | 'email' | 'emailSent' | 'joined' | 'cancelled'>(
    'choose',
  );
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');

  const router = useRouter();
  const postes = getPostesConfig(info.postes, tUsers)
    .map((badge) => badge.label)
    .join(', ');
  const restaurant = info.restaurant.name;

  const handleJoin = async () => {
    const result = await flow.join(token, phone);
    if (result.kind === 'mfa') {
      // Navigation complete voulue: /auth/mfa ramene a cet ecran apres le code.
      window.location.href = MFA_RETURN_URL;
      return;
    }
    if (result.kind === 'password') {
      // Mot de passe a definir d'abord (lien "mot de passe oublie" ou d'activation).
      router.push('/reset-password');
      return;
    }
    if (result.kind === 'joined') {
      setView('joined');
      redirectTimer.current = setTimeout(() => {
        // Rechargement complet VOULU: la nouvelle appartenance ne se lit qu'au
        // prochain chargement serveur (meme regle que l'invitation par e-mail).
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- rechargement complet voulu apres acceptation d'une invitation (2026-12-05)
        window.location.href = `/sites/${result.tenantSlug}/admin`;
      }, 1500);
    }
  };

  const handleSignOut = async () => {
    if (!(await flow.signOut())) return;
    setSessionEmail(null);
    // Retour de Google : le lien n'est plus dans la page, on s'arrete la.
    if (fromGoogle || !token) setView('cancelled');
  };

  const handleEmail = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token) return;
    if (await flow.requestEmailAccess(token, email, phone)) setView('emailSent');
  };

  if (view === 'joined' || view === 'emailSent' || view === 'cancelled') {
    const done = {
      joined: { title: t('successTitle'), body: t('successRedirect') },
      emailSent: { title: tl('emailSentTitle'), body: tl('emailSent') },
      cancelled: { title: tl('cancelledTitle'), body: tl('cancelled') },
    }[view];
    return (
      <div className="w-full text-center">
        {view === 'emailSent' ? (
          <HugeiconsIcon
            icon={Mail01Icon}
            size={48}
            strokeWidth={1.5}
            className="mx-auto mb-4 h-12 w-12 text-[var(--ok-fg)]"
            aria-hidden="true"
          />
        ) : (
          <HugeiconsIcon
            icon={CheckmarkCircle02Icon}
            size={48}
            strokeWidth={1.5}
            className="mx-auto mb-4 h-12 w-12 text-[var(--ok-fg)]"
            aria-hidden="true"
          />
        )}
        <h1 className="auth-serif auth-title mb-2">{done.title}</h1>
        <p className="text-sm text-[var(--secondary)]">{done.body}</p>
        {view === 'joined' ? (
          <HugeiconsIcon
            icon={Loading03Icon}
            size={20}
            strokeWidth={1.5}
            className="mx-auto mt-4 h-5 w-5 animate-spin text-[var(--muted)]"
            aria-hidden="true"
          />
        ) : (
          <p className="mt-6 text-sm">
            <Link href="/login" className="auth-link">
              {t('backToLogin')}
            </Link>
          </p>
        )}
      </div>
    );
  }

  const phoneField = (
    <div className="space-y-1.5">
      <Label htmlFor="invite-phone" className="text-[13.5px] font-medium text-[var(--fg)]">
        {tl('phoneLabel')}
      </Label>
      <Input
        id="invite-phone"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        placeholder={tl('phonePlaceholder')}
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        maxLength={25}
        className={INPUT_CLASS}
      />
      <p className="text-xs text-[var(--muted)]">{tl('phoneHint')}</p>
    </div>
  );

  return (
    <div className="w-full">
      <div className="mb-6 flex items-start gap-3">
        <Avatar className="h-12 w-12 shrink-0 border border-[var(--border)]">
          {info.restaurant.logoUrl && <AvatarImage src={info.restaurant.logoUrl} alt="" />}
          <AvatarFallback>{restaurant.slice(0, 2).toUpperCase()}</AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <h1 className="auth-serif auth-title mb-1">
            {info.firstName ? tl('helloName', { name: info.firstName }) : tl('hello')}
          </h1>
          <p className="text-[15px] text-[var(--secondary)]">
            {tl('invitedBy', { restaurant, postes })}
          </p>
        </div>
      </div>

      {sessionEmail ? (
        <div className="space-y-4">
          <p className="text-sm text-[var(--secondary)]">
            {tl('signedInAs', { email: sessionEmail })}{' '}
            <Button
              type="button"
              variant="link"
              className="auth-link h-auto p-0 align-baseline"
              disabled={flow.busy !== null}
              onClick={handleSignOut}
            >
              {tl('notYou')}
            </Button>
          </p>
          {phoneField}
          <Button
            type="button"
            className="auth-btn-primary h-auto min-h-[var(--auth-button)] whitespace-normal px-5 py-2"
            disabled={flow.busy !== null}
            onClick={handleJoin}
          >
            {flow.busy === 'join' && (
              <HugeiconsIcon
                icon={Loading03Icon}
                size={16}
                strokeWidth={1.5}
                className="mr-2 h-4 w-4 animate-spin"
                aria-hidden="true"
              />
            )}
            {tl('joinCta', { restaurant, postes })}
          </Button>
          {fromGoogle && (
            <Button
              type="button"
              variant="outline"
              className="auth-btn-secondary"
              disabled={flow.busy !== null}
              onClick={handleSignOut}
            >
              {tl('cancel')}
            </Button>
          )}
        </div>
      ) : view === 'email' ? (
        <form method="post" onSubmit={handleEmail} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="invite-email" className="text-[13.5px] font-medium text-[var(--fg)]">
              {tl('emailLabel')}
            </Label>
            <Input
              id="invite-email"
              type="email"
              autoComplete="email"
              required
              maxLength={255}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          {phoneField}
          <Button type="submit" className="auth-btn-primary" disabled={flow.busy !== null}>
            {flow.busy === 'email' && (
              <HugeiconsIcon
                icon={Loading03Icon}
                size={16}
                strokeWidth={1.5}
                className="mr-2 h-4 w-4 animate-spin"
                aria-hidden="true"
              />
            )}
            {tl('emailSubmit')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="w-full"
            onClick={() => setView('choose')}
          >
            {tl('back')}
          </Button>
        </form>
      ) : (
        <div className="space-y-3">
          <Button
            type="button"
            className="auth-btn-primary"
            disabled={flow.busy !== null || !token}
            onClick={() => token && flow.continueWithGoogle(token)}
          >
            {flow.busy === 'google' && (
              <HugeiconsIcon
                icon={Loading03Icon}
                size={16}
                strokeWidth={1.5}
                className="mr-2 h-4 w-4 animate-spin"
                aria-hidden="true"
              />
            )}
            {tl('googleCta')}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="auth-btn-secondary h-auto min-h-[var(--auth-button)] whitespace-normal px-5 py-2"
            disabled={flow.busy !== null || !token}
            onClick={() => setView('email')}
          >
            {tl('emailCta')}
          </Button>
        </div>
      )}

      {flow.error && (
        <Alert variant="destructive" className={`mt-4 ${ERROR_ALERT_CLASS}`}>
          <AlertDescription className="text-sm">{flow.error}</AlertDescription>
        </Alert>
      )}

      <p className="mx-auto mt-6 max-w-sm text-center text-xs leading-relaxed text-[var(--muted)]">
        {tl('oneTime')}
      </p>
    </div>
  );
}
