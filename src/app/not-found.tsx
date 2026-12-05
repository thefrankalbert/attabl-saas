import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowLeft02Icon, Search01Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import {
  ErrorLayout,
  PUBLIC_CTA_PRIMARY,
  PUBLIC_CTA_SECONDARY,
} from '@/components/shared/ErrorLayout';

const POPULAR = [
  { key: 'features', href: '/features' },
  { key: 'pricing', href: '/pricing' },
  { key: 'solutions', href: '/solutions' },
  { key: 'support', href: '/support' },
] as const;

// Titre propre a la page introuvable (le gabarit "%s | ATTABL" du layout
// racine s'applique). Sans lui, l'onglet affichait le titre de l'accueil.
export const metadata: Metadata = {
  title: 'Page introuvable',
  robots: { index: false, follow: false },
};

export default async function NotFound() {
  const t = await getTranslations('common');
  const h = await getTranslations('marketing.header');

  return (
    <ErrorLayout
      variant="public"
      eyebrow={t('errorPages.eyebrow404')}
      title={t('errorPages.publicNotFoundTitle')}
      description={t('errorPages.publicNotFoundBody')}
      actions={
        <>
          <Button asChild className={PUBLIC_CTA_PRIMARY}>
            <Link href="/">
              <HugeiconsIcon icon={ArrowLeft02Icon} size={16} strokeWidth={1.5} />
              {t('backToHome')}
            </Link>
          </Button>
          <Button asChild className={PUBLIC_CTA_SECONDARY}>
            <Link href="/recherche">
              <HugeiconsIcon icon={Search01Icon} size={16} strokeWidth={1.5} />
              {t('errorPages.searchSite')}
            </Link>
          </Button>
        </>
      }
      footer={
        <nav aria-label={t('errorPages.popular')} className="mt-4 flex flex-col items-center gap-3">
          <p className="surtitre text-[11px] text-encre/60 dark:text-white/60">
            {t('errorPages.popular')}
          </p>
          <div className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-[15px] font-medium">
            {POPULAR.map(({ key, href }) => (
              <Link
                key={key}
                href={href}
                className="underline decoration-1 underline-offset-[6px] hover:decoration-2"
              >
                {h(key)}
              </Link>
            ))}
          </div>
        </nav>
      }
    />
  );
}
