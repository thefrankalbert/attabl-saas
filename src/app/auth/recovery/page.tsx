import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AuthShell } from '@/components/auth/AuthShell';
import { AuthCard } from '@/components/auth/AuthCard';

export const dynamic = 'force-dynamic';

/** Meme borne que POST /auth/callback. */
const TOKEN_HASH_MAX = 256;

/**
 * Page intermediaire du lien "mot de passe oublie" (audit securite du
 * 2026-12-13, L4-B5).
 *
 * Ouvrir le lien (GET) ne consomme RIEN: la page affiche seulement un bouton
 * "Continuer" qui poste vers /auth/callback. Un analyseur de liens de
 * messagerie ne grille donc plus le lien, et personne n'est connecte a un
 * compte sans l'avoir decide. Meme forme que /auth/confirm-email-change.
 */
export default async function RecoveryLinkPage({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string }>;
}) {
  const { token_hash: tokenHash } = await searchParams;
  const t = await getTranslations('auth.recoveryLink');
  const valid =
    typeof tokenHash === 'string' && tokenHash !== '' && tokenHash.length <= TOKEN_HASH_MAX;

  return (
    <AuthShell scene="reset">
      <div className="w-full">
        <AuthCard>
          <div className="flex flex-col gap-3 py-2 text-center">
            {valid ? (
              <>
                <h1 className="auth-serif auth-title">{t('title')}</h1>
                <p className="text-sm text-[var(--secondary)]">{t('body')}</p>
                <form method="post" action="/auth/callback">
                  <Input type="hidden" name="token_hash" value={tokenHash} readOnly />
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
        </AuthCard>
      </div>
    </AuthShell>
  );
}
