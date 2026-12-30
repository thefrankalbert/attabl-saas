'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { actionRestoreTenant } from '@/app/actions/platform-admin';
import type { PlatformTenantRow } from '@/types/platform-admin.types';
import type { RunAction } from './tenant-confirms';
import { TenantStatusBadge } from './TenantStatus';

/** La corbeille (Reglages) : chercher et restaurer. */
export function TrashList({
  tenants,
  now,
  isPending,
  run,
}: {
  tenants: PlatformTenantRow[];
  now: number;
  isPending: boolean;
  run: RunAction;
}) {
  const t = useTranslations('admin.platform');
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const visible = q
    ? tenants.filter((x) => x.name.toLowerCase().includes(q) || x.slug.toLowerCase().includes(q))
    : tenants;

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold text-app-text">
        {t('tabTrash')}
        {tenants.length > 0 ? ` (${tenants.length})` : ''}
      </h2>
      {tenants.length > 0 && (
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('searchPlaceholder')}
          aria-label={t('searchPlaceholder')}
          className="h-11 sm:max-w-xs"
        />
      )}
      {visible.length === 0 ? (
        <p className="py-10 text-center text-sm text-app-text-muted">
          {query.trim() ? t('noTrashMatch', { query: query.trim() }) : t('emptyTrash')}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {visible.map((tn) => (
            <li
              key={tn.id}
              className="flex flex-col gap-3 rounded-xl border border-app-border bg-app-elevated p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate font-medium" title={tn.name}>
                    {tn.name}
                  </span>
                  <span className="shrink-0">
                    <TenantStatusBadge tn={tn} now={now} />
                  </span>
                </div>
                <span className="truncate text-xs text-app-text-secondary" title={tn.slug}>
                  {tn.slug}
                </span>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="min-h-[44px]"
                disabled={isPending}
                onClick={() => run(() => actionRestoreTenant(tn.id))}
              >
                {t('actionRestore')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
