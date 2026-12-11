'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowUpRight01Icon, Search01Icon } from '@hugeicons/core-free-icons';
import { Input } from '@/components/ui/input';

export type SearchEntry = { href: string; title: string; description: string };

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function SearchClient({
  entries,
  initialQuery,
  placeholder,
  label,
  emptyLabel,
}: {
  entries: SearchEntry[];
  initialQuery: string;
  placeholder: string;
  label: string;
  emptyLabel: string;
}) {
  const [query, setQuery] = useState(initialQuery);

  const results = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return entries;
    return entries.filter((e) => normalize(`${e.title} ${e.description}`).includes(q));
  }, [entries, query]);

  return (
    <div>
      <div className="relative">
        <HugeiconsIcon
          icon={Search01Icon}
          size={28}
          strokeWidth={1.5}
          className="pointer-events-none absolute left-0 top-2 text-encre/60 dark:text-white/60"
          aria-hidden="true"
        />
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          aria-label={label}
          autoFocus={initialQuery === ''}
          className="h-auto min-h-11 rounded-none border-0 border-b border-trait bg-transparent px-0 pb-4 pl-[46px] pt-1.5 font-titre text-[26px] text-encre shadow-none focus-visible:border-encre focus-visible:ring-0 sm:text-[32px] dark:text-white dark:focus-visible:border-white"
        />
      </div>

      {results.length === 0 ? (
        <p className="mt-10 text-base text-encre/70 dark:text-white/70">{emptyLabel}</p>
      ) : (
        <ul className="mt-8 divide-y divide-trait border-y border-trait">
          {results.map((e) => (
            <li key={e.href}>
              <Link
                href={e.href}
                className="group flex items-start justify-between gap-4 py-4 transition-colors hover:bg-gris"
              >
                <span className="min-w-0">
                  <span className="block font-titre text-[22px] leading-[1.15] text-encre dark:text-white">
                    {e.title}
                  </span>
                  <span className="mt-1 block text-[15px] leading-[1.5] text-encre/70 dark:text-white/70">
                    {e.description}
                  </span>
                </span>
                <HugeiconsIcon
                  icon={ArrowUpRight01Icon}
                  size={20}
                  strokeWidth={1.5}
                  className="mt-1 shrink-0 text-encre/60 transition-colors group-hover:text-encre dark:text-white/60 dark:group-hover:text-white"
                  aria-hidden="true"
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
