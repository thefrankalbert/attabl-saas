'use client';

import { useTranslations, useLocale } from 'next-intl';
import { Delete02Icon, PencilEdit01Icon, PlusSignIcon } from '@hugeicons/core-free-icons';
import { Card } from '@/components/ui/card';
import { StatusBadge } from '@/components/admin/shared/StatusBadge';
import { CELL_CLS, HEAD_CLS } from '@/components/admin/dashboard/orders-table.constants';
import { cn } from '@/lib/utils';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { LOT3_ACTIONS, type AuditLogEntry } from './types';

/** Les seules actions ou "Valide par" a un sens (ecrites par la base). */
const VALIDATED_BY_ACTIONS: ReadonlySet<string> = new Set([
  'manager_override_used',
  'manager_override_granted',
]);

interface AuditLogTableProps {
  logs: AuditLogEntry[];
}

export default function AuditLogTable({ logs }: AuditLogTableProps) {
  const t = useTranslations('auditLog');
  const locale = useLocale();

  const formatDate = (iso: string) => {
    const d = new Date(iso);
    return (
      d.toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' }) +
      ' ' +
      d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    );
  };

  const actionBadge = (action: string) => {
    switch (action) {
      case 'create':
        return (
          <StatusBadge tone="success" icon={PlusSignIcon}>
            {t('actionCreate')}
          </StatusBadge>
        );
      case 'update':
        return (
          <StatusBadge tone="neutral" icon={PencilEdit01Icon}>
            {t('actionUpdate')}
          </StatusBadge>
        );
      case 'delete':
        return (
          <StatusBadge tone="destructive" icon={Delete02Icon}>
            {t('actionDelete')}
          </StatusBadge>
        );
      default:
        return (
          <StatusBadge>
            {(LOT3_ACTIONS as readonly string[]).includes(action)
              ? t(`action_${action}` as Parameters<typeof t>[0])
              : action}
          </StatusBadge>
        );
    }
  };

  const entityLabel = (type: string) => {
    const key = `entity_${type}` as Parameters<typeof t>[0];
    try {
      return t(key);
    } catch {
      return type;
    }
  };

  const renderChanges = (entry: AuditLogEntry) => {
    // Lot 3 : un geste valide par un responsable porte les DEUX noms (B.6).
    // Seules les deux actions ecrites par la base l'affichent : le champ ne
    // vaut rien sur une autre ligne (la base refuse aussi qu'un membre l'ecrive).
    const approver = VALIDATED_BY_ACTIONS.has(entry.action)
      ? entry.metadata?.approbateur_nom
      : undefined;
    if (typeof approver === 'string' && approver) {
      return (
        <span className="text-[10px] text-app-text-muted">
          {t('validatedBy', { name: approver })}
        </span>
      );
    }
    if (entry.action === 'create' && entry.new_data) {
      const keys = Object.keys(entry.new_data).slice(0, 3);
      return (
        <span className="text-[10px] text-app-text-muted">
          {keys.map((k) => `${k}: ${String(entry.new_data![k])}`).join(', ')}
          {Object.keys(entry.new_data).length > 3 && '...'}
        </span>
      );
    }
    if (entry.action === 'update' && entry.old_data && entry.new_data) {
      const changedKeys = Object.keys(entry.new_data).filter(
        (k) => JSON.stringify(entry.old_data![k]) !== JSON.stringify(entry.new_data![k]),
      );
      if (changedKeys.length === 0) return null;
      return (
        <span className="text-[10px] text-app-text-muted">
          {changedKeys.slice(0, 2).map((k) => (
            <span key={k}>
              {k}:{' '}
              <span className="line-through text-[var(--destructive)]">
                {String(entry.old_data![k] ?? ' - ')}
              </span>
              {' → '}
              <span className="text-[var(--success)]">{String(entry.new_data![k] ?? ' - ')}</span>
              {', '}
            </span>
          ))}
          {changedKeys.length > 2 && `+${changedKeys.length - 2} ${t('more')}`}
        </span>
      );
    }
    return null;
  };

  return (
    <Card className="overflow-hidden">
      {/* Desktop table */}
      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className={cn(HEAD_CLS, 'text-left')}>{t('colDate')}</TableHead>
              <TableHead className={cn(HEAD_CLS, 'text-left')}>{t('colUser')}</TableHead>
              <TableHead className={cn(HEAD_CLS, 'text-center')}>{t('colAction')}</TableHead>
              <TableHead className={cn(HEAD_CLS, 'text-left')}>{t('colEntity')}</TableHead>
              <TableHead className={cn(HEAD_CLS, 'text-left')}>{t('colDetails')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {logs.map((entry) => (
              <TableRow key={entry.id}>
                <TableCell className={cn(CELL_CLS, 'text-app-text-secondary')}>
                  {formatDate(entry.created_at)}
                </TableCell>
                <TableCell className={CELL_CLS}>
                  <div>
                    <span className="text-sm text-app-text">{entry.user_email || ' - '}</span>
                    {entry.user_role && (
                      <span className="ml-1.5 text-[10px] text-app-text-muted font-medium">
                        ({entry.user_role})
                      </span>
                    )}
                  </div>
                </TableCell>
                <TableCell className={cn(CELL_CLS, 'text-center')}>
                  {actionBadge(entry.action)}
                </TableCell>
                <TableCell className={CELL_CLS}>
                  <span className="text-sm font-medium text-app-text">
                    {entityLabel(entry.entity_type)}
                  </span>
                </TableCell>
                <TableCell className={cn(CELL_CLS, 'max-w-xs whitespace-normal')}>
                  {renderChanges(entry)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Mobile cards */}
      <div className="md:hidden divide-y divide-app-border/60">
        {logs.map((entry) => (
          <div key={entry.id} className="p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-app-text-muted">{formatDate(entry.created_at)}</span>
              {actionBadge(entry.action)}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-app-text">
                {entityLabel(entry.entity_type)}
              </span>
            </div>
            <div className="text-xs text-app-text-secondary">
              {entry.user_email || ' - '}
              {entry.user_role && ` (${entry.user_role})`}
            </div>
            {(() => {
              const changes = renderChanges(entry);
              return changes ? <div className="pt-1">{changes}</div> : null;
            })()}
          </div>
        ))}
      </div>
    </Card>
  );
}
