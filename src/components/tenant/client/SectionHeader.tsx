import { TenantLink } from './StorefrontLink';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowRight01Icon } from '@hugeicons/core-free-icons';
import type { ReactNode } from 'react';

interface Props {
  title: string;
  subtitle?: string | ReactNode;
  /** Restaurant dont depend le lien "voir tout" (requis avec seeAllPath). */
  slug?: string;
  /** Chemin de la vitrine, ex: '/menu'. */
  seeAllPath?: string;
  /** Translated label for the "see all" link (required when seeAllPath is set). */
  seeAllLabel?: string;
}

export function SectionHeader({ title, subtitle, slug, seeAllPath, seeAllLabel }: Props) {
  return (
    <div className="flex items-end justify-between gap-3 px-4 pb-3.5 pt-5">
      <div className="min-w-0">
        <h2 className="truncate text-[18.5px] font-semibold leading-[1.15] tracking-[-0.6px] text-[var(--color-ink)]">
          {title}
        </h2>
        {subtitle && (
          <p className="mt-[3px] text-[12.5px] tracking-[-0.1px] text-[var(--color-ink-muted)]">
            {subtitle}
          </p>
        )}
      </div>
      {slug && seeAllPath && seeAllLabel && (
        <TenantLink
          slug={slug}
          path={seeAllPath}
          className="-my-3.5 flex shrink-0 items-center gap-0.5 py-3.5 text-[13px] font-medium text-[var(--color-accent)]"
        >
          {seeAllLabel}{' '}
          <HugeiconsIcon
            icon={ArrowRight01Icon}
            size={14}
            strokeWidth={2}
            className="h-3.5 w-3.5"
          />
        </TenantLink>
      )}
    </div>
  );
}
