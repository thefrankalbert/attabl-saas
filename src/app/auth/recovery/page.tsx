'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AuthShell } from '@/components/auth/AuthShell';
import { AuthCard } from '@/components/auth/AuthCard';
import { AuthFormSkeleton } from '@/components/auth/AuthFormSkeleton';

/** Meme borne que POST /auth/callback. */
const TOKEN_HASH_MAX = 256;

/**
 * Jeton du FRAGMENT `#t=` (jamais envoye a un serveur, ni journalise), efface
 * aussitot de la barre d'adresse et de l'historique. Meme forme que
 * /auth/activation (audit securite du 2026-12-13, M-1 et I-1).
 */
function takeTokenFromLocation(): string | null {
  const token = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('t');
  // Efface le fragment quel que soit son contenu (format inconnu compris).
  if (window.location.hash) {
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname + window.location.search,
    );
  }
  return token && token.length <= TOKEN_HASH_MAX ? token : null;
}

/**
 * Page intermediaire du lien "mot de passe oublie" (audit securite du
 * 2026-12-13, L4-B5).
 *
 * Ouvrir le lien (GET) ne consomme RIEN: la page affiche seulement un bouton
 * "Continuer" qui poste le jeton, dans le corps du formulaire, vers
 * /auth/callback. Un analyseur de liens de messagerie ne grille donc plus le
 * lien, et personne n'est connecte a un compte sans l'avoir decide.
 */
export default function RecoveryLinkPage() {
  const t = useTranslations('auth.recoveryLink');
  // undefined = pas encore lu; le fragment est efface des sa lecture (mode strict).
  const tokenRef = useRef<string | null | undefined>(undefined);
  const [token, setToken] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (tokenRef.current === undefined) tokenRef.current = takeTokenFromLocation();
    setToken(tokenRef.current);
  }, []);

  return (
    <AuthShell scene="reset">
      <div className="w-full">
        <AuthCard>
          {token === undefined ? (
            <AuthFormSkeleton />
          ) : (
            <div className="flex flex-col gap-3 py-2 text-center">
              {token ? (
                <>
                  <h1 className="auth-serif auth-title">{t('title')}</h1>
                  <p className="text-sm text-[var(--secondary)]">{t('body')}</p>
                  <form method="post" action="/auth/callback">
                    <Input type="hidden" name="token_hash" value={token} readOnly />
                    <Input type="hidden" name="type" value="recovery" readOnly />
                    <Button type="submit" className="auth-btn-primary mt-1">
                      {t('continueButton')}
                    </Button>
                  </form>
                </>
              ) : (
                <>
                  <h1 className="auth-serif auth-title">{t('invalidTitle')}</h1>
                  <p className="text-sm text-[var(--secondary)]">{t('invalidBody')}</p>
                  <Link href="/forgot-password" className="auth-link self-center text-sm">
                    {t('newLink')}
                  </Link>
                </>
              )}
            </div>
          )}
        </AuthCard>
      </div>
    </AuthShell>
  );
}
