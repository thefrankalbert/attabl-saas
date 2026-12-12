import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { BetaFeedbackTabs } from '@/components/marketing/beta/BetaFeedbackTabs';
import { LocaleToggle } from '@/components/marketing/LocaleToggle';

export const metadata: Metadata = {
  title: 'Retours de la beta',
  robots: { index: false, follow: false },
};

/**
 * Page plein ecran des testeurs : sans l'en-tete ni le pied de page de la vitrine (le
 * style ci-dessous les masque tant que la page est affichee), pour tenir sans defiler.
 */
export default function BetaFeedbackPage() {
  const t = useTranslations('betaFeedback');

  return (
    <div className="relative isolate min-h-dvh overflow-x-clip bg-nuit">
      <style>{`.marketing-shell>header,.marketing-shell>footer{display:none}`}</style>
      <Image
        src="/marketing/home/hero-service-169.webp"
        alt=""
        fill
        priority
        sizes="100vw"
        className="-z-10 object-cover lg:object-right"
      />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-black/45" />

      <div className="mx-auto flex min-h-dvh w-full max-w-[1120px] flex-col gap-1 px-3 pb-[max(0.25rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] sm:pt-[max(0.25rem,env(safe-area-inset-top))] sm:gap-2 sm:px-5 [@media(min-height:820px)]:py-4">
        <div className="flex items-center justify-between gap-3 max-sm:absolute max-sm:right-3 max-sm:top-[max(1rem,env(safe-area-inset-top))]">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center text-[20px] font-semibold tracking-[-0.03em] text-white max-sm:hidden"
          >
            Attabl
          </Link>
          <LocaleToggle className="border-white/30 text-white hover:border-white/60 hover:text-white dark:border-white/30 dark:text-white dark:hover:border-white/60" />
        </div>

        <div className="my-auto grid min-w-0 items-start gap-1 sm:gap-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,560px)] lg:items-center lg:gap-12">
          <div className="min-w-0 text-white">
            <p className="surtitre hidden text-white/70 lg:block">{t('eyebrow')}</p>
            <h1 className="text-balance text-center max-sm:min-h-12 max-sm:pr-14 max-sm:text-left font-titre text-[22px] leading-[1.1] tracking-[-0.015em] sm:text-[34px] lg:mt-4 lg:text-left lg:text-[52px]">
              {t('title')} <span className="whitespace-nowrap">{t('titleCta')}</span>
            </h1>
            <p className="mt-4 hidden max-w-[46ch] text-[16px] leading-[1.55] text-white/80 lg:block">
              {t('subtitle')}
            </p>
            <p className="mt-3 hidden text-[13px] text-white/60 lg:block">{t('note')}</p>
          </div>
          <div className="mx-auto w-full min-w-0 max-w-[560px]">
            <BetaFeedbackTabs />
          </div>
        </div>
      </div>
    </div>
  );
}
