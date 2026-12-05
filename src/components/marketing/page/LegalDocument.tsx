import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { MUTED, PAGE_CONTAINER } from './MarketingPage';

export const LEGAL_LINK =
  'font-medium text-encre underline decoration-1 underline-offset-4 hover:decoration-2 dark:text-white';

/** Document juridique: titre, sommaire sticky des lg, colonne de lecture ~70ch. */
export function LegalDocument({
  heading,
  lastUpdate,
  sections,
  children,
}: {
  heading: string;
  lastUpdate: string;
  sections: { id: string; title: string }[];
  children: ReactNode;
}) {
  return (
    <>
      <header className="border-b border-trait">
        <div className={cn(PAGE_CONTAINER, 'pb-10 pt-14 sm:pt-20 lg:pb-14 lg:pt-24')}>
          <p className="surtitre text-encre/60 dark:text-white/60">{lastUpdate}</p>
          <h1 className="mt-4 max-w-[20ch] text-balance font-titre text-[40px] leading-[1.03] tracking-[-0.015em] text-encre sm:text-[56px] dark:text-white">
            {heading}
          </h1>
        </div>
      </header>
      <div
        className={cn(
          PAGE_CONTAINER,
          'grid gap-10 py-12 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-20 lg:py-20',
        )}
      >
        <nav aria-label={heading} className="hidden lg:block">
          <ol className="sticky top-24 space-y-1 border-l border-trait">
            {sections.map((s, i) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className="-ml-px block border-l border-transparent py-1.5 pl-4 text-[14px] leading-[1.4] text-encre/70 hover:border-encre hover:text-encre dark:text-white/70 dark:hover:border-white dark:hover:text-white"
                >
                  <span className="mr-2 font-mono text-[12px] text-encre/60 dark:text-white/60">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <div className="min-w-0 max-w-[70ch]">{children}</div>
      </div>
    </>
  );
}

export function LegalSection({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className="scroll-mt-24 border-b border-trait pb-10 pt-10 first:pt-0 last:border-b-0"
    >
      <h2 className="text-balance font-titre text-[26px] leading-[1.15] tracking-[-0.01em] text-encre sm:text-[30px] dark:text-white">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function LegalBody({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn('mt-4 text-[17px] leading-[1.7]', MUTED, className)}>{children}</p>;
}

export function LegalBullets({ items }: { items: string[] }) {
  return (
    <ul
      className={cn(
        'mt-4 list-disc space-y-2 pl-5 text-[17px] leading-[1.7] marker:text-encre/40 dark:marker:text-white/40',
        MUTED,
      )}
    >
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}
