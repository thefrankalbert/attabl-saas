import type { Metadata } from 'next';
import { BetaFeedbackForm } from '@/components/marketing/beta/BetaFeedbackForm';

export const metadata: Metadata = {
  title: 'Retours de la beta',
  robots: { index: false, follow: false },
};

export default function BetaFeedbackPage() {
  return (
    <section className="bg-white dark:bg-zinc-950">
      <div className="mx-auto max-w-xl px-5 pb-20 pt-12 sm:px-7 sm:pb-[110px] sm:pt-[72px]">
        <BetaFeedbackForm />
      </div>
    </section>
  );
}
