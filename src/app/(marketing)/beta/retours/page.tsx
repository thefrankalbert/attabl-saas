import type { Metadata } from 'next';
import { BetaFeedbackTabs } from '@/components/marketing/beta/BetaFeedbackTabs';

export const metadata: Metadata = {
  title: 'Retours de la beta',
  robots: { index: false, follow: false },
};

export default function BetaFeedbackPage() {
  return (
    <section className="bg-white dark:bg-zinc-950">
      <div className="mx-auto max-w-2xl px-5 pb-20 pt-12 sm:px-7 sm:pb-[110px] sm:pt-[72px]">
        <BetaFeedbackTabs />
      </div>
    </section>
  );
}
