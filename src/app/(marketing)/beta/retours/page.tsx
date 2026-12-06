import type { Metadata } from 'next';
import { useTranslations } from 'next-intl';
import { BetaFeedbackTabs } from '@/components/marketing/beta/BetaFeedbackTabs';
import { PAGE_CONTAINER, PageIntro } from '@/components/marketing/page/MarketingPage';
import { cn } from '@/lib/utils';

export const metadata: Metadata = {
  title: 'Retours de la beta',
  robots: { index: false, follow: false },
};

export default function BetaFeedbackPage() {
  const t = useTranslations('betaFeedback');

  return (
    <>
      <PageIntro
        eyebrow={t('eyebrow')}
        title={
          <>
            {t('title')} <span className="whitespace-nowrap">{t('titleCta')}</span>
          </>
        }
        lead={t('subtitle')}
      />
      <section className={cn(PAGE_CONTAINER, 'py-12 lg:py-20')}>
        <div className="max-w-2xl">
          <BetaFeedbackTabs />
        </div>
      </section>
    </>
  );
}
