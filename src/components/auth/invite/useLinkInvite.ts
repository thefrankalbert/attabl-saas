'use client';

import { PASSWORD_RESET_REQUIRED_CODE } from '@/lib/auth/password-step';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { createClient } from '@/lib/supabase/client';
import { logger } from '@/lib/logger';

/** Ecran de confirmation apres Google ; adresse fixe, encodee pour /auth/mfa (N4). */
const GOOGLE_RETURN_PATH = '/auth/accept-invite?suite=google';
export const MFA_RETURN_URL = `/auth/mfa?next=${encodeURIComponent(GOOGLE_RETURN_PATH)}`;

type JoinResult =
  | { kind: 'joined'; tenantSlug: string }
  | { kind: 'mfa' }
  | { kind: 'password' }
  | { kind: 'error'; message: string };

async function readError(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: unknown };
    return typeof data.error === 'string' ? data.error : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Appels du parcours "lien WhatsApp" de la page d'acceptation (lot 4,
 * conception A.2 a A.5). Le jeton (lu dans le fragment `#t=`) part toujours en
 * corps JSON, jamais dans une adresse.
 */
export function useLinkInvite() {
  const t = useTranslations('auth.invite');
  const [busy, setBusy] = useState<'google' | 'email' | 'join' | 'signout' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const post = (url: string, body: unknown, method: 'POST' | 'DELETE' = 'POST') =>
    fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: method === 'POST' ? JSON.stringify(body) : undefined,
    });

  /** Pose le cookie signe puis part chez Google ; le callback revient ici. */
  async function continueWithGoogle(token: string): Promise<void> {
    setBusy('google');
    setError(null);
    try {
      const res = await post('/api/invitations/intent', { token });
      if (!res.ok) {
        setError(await readError(res, t('acceptError')));
        setBusy(null);
        return;
      }
      const { error: oauthError } = await createClient().auth.signInWithOAuth({
        provider: 'google',
        options: {
          // Meme origine que la page : le cookie d'invitation est lie a l'hote, le
          // retour de Google doit donc revenir sur CET hote (audit PR #550 F4).
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (oauthError) throw oauthError;
    } catch (err) {
      logger.error('Invitation: connexion Google impossible', err);
      setError(t('serverError'));
      setBusy(null);
    }
  }

  /** Le lien devient une invitation par e-mail. Reponse identique dans tous les cas. */
  async function requestEmailAccess(token: string, email: string, phone: string): Promise<boolean> {
    setBusy('email');
    setError(null);
    try {
      const res = await post('/api/invitations/link/email', { token, email, phone });
      if (!res.ok) {
        setError(await readError(res, t('acceptError')));
        return false;
      }
      return true;
    } catch {
      setError(t('serverError'));
      return false;
    } finally {
      setBusy(null);
    }
  }

  /** "Rejoindre" : seul chemin d'acceptation, toujours apres un clic. */
  async function join(token: string | null, phone: string): Promise<JoinResult> {
    setBusy('join');
    setError(null);
    try {
      const res = await post('/api/invitations/accept-link', token ? { token, phone } : { phone });
      const data = (await res.json().catch(() => ({}))) as {
        tenantSlug?: string;
        error?: string;
        code?: string;
      };
      if (res.ok) return { kind: 'joined', tenantSlug: data.tenantSlug ?? '' };
      if (res.status === 403 && data.code === PASSWORD_RESET_REQUIRED_CODE) {
        return { kind: 'password' };
      }
      if (res.status === 403 && data.code === 'MFA_REQUIRED') {
        // Le jeton du fragment ne survit pas a /auth/mfa : on le confie au
        // cookie signe, que l'ecran de retour relit.
        if (token) await post('/api/invitations/intent', { token });
        return { kind: 'mfa' };
      }
      const message = data.error || t('acceptError');
      setError(message);
      return { kind: 'error', message };
    } catch {
      setError(t('serverError'));
      return { kind: 'error', message: t('serverError') };
    } finally {
      setBusy(null);
    }
  }

  /** "Ce n'est pas vous ?" ou "Annuler" : ferme la session, efface le cookie. */
  async function signOut(): Promise<boolean> {
    setBusy('signout');
    setError(null);
    try {
      const res = await post('/api/invitations/accept-link', null, 'DELETE');
      return res.ok;
    } catch {
      setError(t('serverError'));
      return false;
    } finally {
      setBusy(null);
    }
  }

  return { busy, error, continueWithGoogle, requestEmailAccess, join, signOut };
}
