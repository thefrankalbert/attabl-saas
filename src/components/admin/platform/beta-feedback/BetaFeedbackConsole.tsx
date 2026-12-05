'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { DeviceProvider } from '@/contexts/DeviceContext';
import { ResponsiveDataTable } from '@/components/admin/ResponsiveDataTable';
import type { BetaFeedbackRow } from '@/services/beta-feedback.service';
import { useBetaFeedbackColumns } from './BetaFeedbackColumns';
import { KindBadge, SeverityBadge, StatusBadge } from './BetaFeedbackBadges';
import { BetaFeedbackDetail } from './BetaFeedbackDetail';
import { ALL, BetaFeedbackFilters, type Filters } from './BetaFeedbackFilters';

interface BetaFeedbackConsoleProps {
  rows: BetaFeedbackRow[];
  loadFailed: boolean;
}

const NO_FILTER: Filters = { query: '', kind: ALL, severity: ALL, status: ALL };

function Counter({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-xl border border-app-border bg-app-card px-4 py-3">
      <span className="text-xs text-app-text-muted">{label}</span>
      <span className="text-xl font-semibold">{value}</span>
    </div>
  );
}

function applyFilters(rows: BetaFeedbackRow[], f: Filters): BetaFeedbackRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (f.kind === ALL || r.type_retour === f.kind) &&
      (f.severity === ALL || r.gravite === f.severity) &&
      (f.status === ALL || r.statut === f.status) &&
      (!q ||
        r.prenom.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        (r.ecran ?? '').toLowerCase().includes(q)),
  );
}

export function BetaFeedbackConsole({ rows, loadFailed }: BetaFeedbackConsoleProps) {
  const t = useTranslations('admin.platform.betaFeedback');
  const locale = useLocale();
  const [filters, setFilters] = useState<Filters>(NO_FILTER);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const columns = useBetaFeedbackColumns(setSelectedId);

  const filtered = useMemo(() => applyFilters(rows, filters), [rows, filters]);
  const selected = rows.find((r) => r.id === selectedId) ?? null;

  const date = new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short' });

  // Meme coquille que PlatformConsole : shell plein ecran hors de tout shell admin,
  // <main#main-content> est le seul conteneur scrollable.
  return (
    <DeviceProvider>
      <div className="flex h-dvh flex-col overflow-hidden bg-app-bg text-app-text dark:[--color-status-success:oklch(0.7_0.15_150)] dark:[--color-status-warning:#fbbf24] dark:[--color-status-error:#f87171] dark:[--color-status-info:#60a5fa]">
        <header className="flex flex-col gap-3 border-b border-app-border px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex flex-col gap-0.5">
            <h1 className="text-lg font-semibold sm:text-xl">{t('title')}</h1>
            <p className="text-sm text-app-text-secondary">{t('subtitle')}</p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/admin/platform"
              className="inline-flex min-h-[44px] items-center rounded-lg border border-app-border px-4 text-sm text-app-text-secondary transition-colors hover:bg-app-hover"
            >
              {t('back')}
            </Link>
          </div>
        </header>

        <main id="main-content" className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
            {loadFailed && (
              <p
                role="alert"
                className="rounded-xl border border-app-border bg-status-error-bg px-4 py-3 text-sm text-status-error"
              >
                {t('loadFailed')}
              </p>
            )}
            <div className="grid grid-cols-3 gap-3">
              <Counter
                label={t('countNew')}
                value={rows.filter((r) => r.statut === 'nouveau').length}
              />
              <Counter
                label={t('countInProgress')}
                value={rows.filter((r) => r.statut === 'en_cours').length}
              />
              <Counter label={t('countTotal')} value={rows.length} />
            </div>
            <BetaFeedbackFilters filters={filters} onChange={setFilters} />
            <p className="text-xs text-app-text-muted" aria-live="polite">
              {t('results', { count: filtered.length, total: rows.length })}
            </p>
            <ResponsiveDataTable
              columns={columns}
              data={filtered}
              pageSize={25}
              storageKey="beta-feedback"
              emptyMessage={rows.length > 0 ? t('emptyFiltered') : t('empty')}
              onRowClick={(r) => setSelectedId(r.id)}
              mobileConfig={{
                renderCard: (r) => (
                  <div className="flex flex-col gap-2 rounded-xl border border-app-border bg-app-card p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{r.prenom}</span>
                      <span className="text-xs text-app-text-muted">
                        {date.format(new Date(r.created_at))}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <KindBadge value={r.type_retour} />
                      <SeverityBadge value={r.gravite} />
                      <StatusBadge value={r.statut} />
                    </div>
                    <p className="line-clamp-2 text-sm text-app-text-secondary">{r.description}</p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="self-start"
                      aria-label={t('openFor', { name: r.prenom })}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedId(r.id);
                      }}
                    >
                      {t('open')}
                    </Button>
                  </div>
                ),
              }}
            />
          </div>
        </main>
        <BetaFeedbackDetail row={selected} onClose={() => setSelectedId(null)} />
      </div>
    </DeviceProvider>
  );
}
