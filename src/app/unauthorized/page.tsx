import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { HugeiconsIcon } from '@hugeicons/react';
import { SecurityBlockIcon } from '@hugeicons/core-free-icons';
import { AuthFrame } from '@/components/auth/AuthFrame';

export default async function UnauthorizedPage() {
  const t = await getTranslations('unauthorized');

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
        </div>
      </AuthFrame>
    </div>
  );
}
