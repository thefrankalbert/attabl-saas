'use client';

import { useState, useEffect, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { Alert02Icon, ScrollTextIcon } from '@hugeicons/core-free-icons';
import { ListRowsSkeleton } from '@/components/admin/skeletons/ListRowsSkeleton';
import { createClient } from '@/lib/supabase/client';
import { createAuditReadService } from '@/services/audit.service';
import { useSessionState } from '@/hooks/useSessionState';
import { Button } from '@/components/ui/button';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import { PAGE_SIZE, type AuditLogEntry } from './audit-log/types';
import AuditLogFilters from './audit-log/AuditLogFilters';
import AuditLogTable from './audit-log/AuditLogTable';
import AuditLogPagination from './audit-log/AuditLogPagination';

interface AuditLogClientProps {
  tenantId: string;
  initialLogs?: Record<string, unknown>[];
  initialCount?: number;
}

export default function AuditLogClient({
  tenantId,
  initialLogs,
  initialCount,
}: AuditLogClientProps) {
  const t = useTranslations('auditLog');

  const [logs, setLogs] = useState<AuditLogEntry[]>(
    // Supabase join type gap
    (initialLogs as unknown as AuditLogEntry[]) || [],
  );
  const [loading, setLoading] = useState(!initialLogs);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useSessionState('auditLog:page', 0);
  const [totalCount, setTotalCount] = useState(initialCount || 0);

  // Filters
  const [filterAction, setFilterAction] = useSessionState<string>('auditLog:filterAction', '');
  const [filterEntity, setFilterEntity] = useSessionState<string>('auditLog:filterEntity', '');
  const [searchEmail, setSearchEmail] = useSessionState('auditLog:searchEmail', '');

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const service = createAuditReadService(createClient());
      const { logs: data, count } = await service.listLogs({
        tenantId,
        page,
        pageSize: PAGE_SIZE,
        action: filterAction || undefined,
        entityType: filterEntity || undefined,
        searchEmail: searchEmail || undefined,
      });
      setLogs((data as AuditLogEntry[]) || []);
      setTotalCount(count);
    } catch {
      setError(t('loadError'));
    } finally {
      setLoading(false);
    }
  }, [tenantId, page, filterAction, filterEntity, searchEmail, t]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const totalPages = Math.ceil(totalCount / PAGE_SIZE);

  const handleFilterReset = () => {
    setFilterAction('');
    setFilterEntity('');
    setSearchEmail('');
    setPage(0);
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
      <div className="shrink-0 space-y-4">
        <AdminPageHeader
          title={t('title')}
          actions={
            <AuditLogFilters
              filterAction={filterAction}
              filterEntity={filterEntity}
              searchEmail={searchEmail}
              setFilterAction={setFilterAction}
              setFilterEntity={setFilterEntity}
              setSearchEmail={setSearchEmail}
              setPage={setPage}
              onReset={handleFilterReset}
            />
          }
        />
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide mt-4">
        {/* Log entries */}
        {loading ? (
          <ListRowsSkeleton />
        ) : error ? (
          <div role="alert">
            <AdminEmptyState
              icon={Alert02Icon}
              title={t('errorTitle')}
              description={error}
              action={
                <Button variant="outline" size="sm" onClick={fetchLogs}>
                  {t('retry')}
                </Button>
              }
            />
          </div>
        ) : logs.length === 0 ? (
          <AdminEmptyState icon={ScrollTextIcon} title={t('empty')} description={t('emptyDesc')} />
        ) : (
          <>
            <AuditLogTable logs={logs} />

            {/* Pagination */}
            {totalPages > 1 && (
              <AuditLogPagination
                page={page}
                totalPages={totalPages}
                totalCount={totalCount}
                setPage={setPage}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
