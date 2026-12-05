import { getTranslations } from 'next-intl/server';
import { MUTED, PAGE_CONTAINER, SectionHeading } from '@/components/marketing/page/MarketingPage';
import { cn } from '@/lib/utils';

const STEPS = ['s1', 's2', 's3'] as const;

export async function SolutionsSteps() {
  const t = await getTranslations('marketing.solutions.steps');
  return (
    <section className="border-b border-trait bg-gris text-encre dark:text-white">
      <div className={cn(PAGE_CONTAINER, 'py-16 lg:py-24')}>
        <SectionHeading title={t('title')} lead={t('subtitle')} />
        <div className="mt-12 grid gap-10 md:grid-cols-3 md:gap-0">
          {STEPS.map((s, i) => (
            <div
              key={s}
              className="md:border-l md:border-trait md:px-8 md:first:border-l-0 md:first:pl-0"
            >
              <p
                aria-hidden="true"
                className="font-titre text-[48px] leading-none text-encre/55 dark:text-white/50"
              >
                {String(i + 1).padStart(2, '0')}
              </p>
              <h3 className="mt-4 text-[18px] font-medium">{t(`${s}.title`)}</h3>
              <p className={cn('mt-2 text-[15px] leading-[1.55]', MUTED)}>{t(`${s}.body`)}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
