import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { HugeiconsIcon } from '@hugeicons/react';
import { SecurityBlockIcon } from '@hugeicons/core-free-icons';
import { createClient } from '@/lib/supabase/server';
import { AuthFrame } from '@/components/auth/AuthFrame';
import DeleteAccountSection from '@/components/features/settings/DeleteAccountSection';

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function UnauthorizedPage() {
  // Un membre du personnel d'un restaurant gele n'atteint QUE cette page (le
  // proxy le renvoie vers /subscription, qu'il ne peut pas ouvrir): il garde ici,
  // en lien discret, la suppression de son compte (Apple 5.1.1(v)).
  const t = await getTranslations('unauthorized');
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    // Meme cadre photo que les pages de connexion (AuthFrame). Le conteneur
    // `h-full overflow-y-auto` est le seul qui defile sous 1024px (regle 08).
    <div className="h-full overflow-y-auto">
      <AuthFrame scene="unauthorized">
        <div className="text-center">
          <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-[var(--err-bg)]">
            <HugeiconsIcon
              icon={SecurityBlockIcon}
              size={32}
              strokeWidth={1.5}
              className="h-8 w-8 text-[var(--err-fg)]"
              aria-hidden="true"
            />
          </div>
          <h1 className="auth-serif auth-title mb-3">{t('title')}</h1>
          <p className="mb-8 text-[15px] leading-relaxed text-[var(--secondary)]">{t('body')}</p>
          <div className="flex flex-col gap-3">
            <Link href="/admin/tenants" className="auth-btn-primary">
              {t('myEstablishments')}
            </Link>
            <Link href="/login" className="auth-link self-center text-sm">
              {t('signInAgain')}
            </Link>
          </div>
          {user && (
            <div className="mt-4">
              <DeleteAccountSection variant="staff" presentation="link" />
            </div>
          )}
        </div>
      </AuthFrame>
    </div>
  );
}
