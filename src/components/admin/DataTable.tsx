'use client';

import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  getPaginationRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
  type VisibilityState,
  type Column,
} from '@tanstack/react-table';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useSessionState } from '@/hooks/useSessionState';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  ArrowUp01Icon,
  ArrowUpDownIcon,
} from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

// --- SortableHeader helper ------------------------------

interface SortableHeaderProps<TData, TValue> {
  column: Column<TData, TValue>;
  children: React.ReactNode;
  className?: string;
}

export function SortableHeader<TData, TValue>({
  column,
  children,
  className,
}: SortableHeaderProps<TData, TValue>) {
  const sorted = column.getIsSorted();

  return (
    <Button
      type="button"
      variant="ghost"
      onClick={() => column.toggleSorting(sorted === 'asc')}
      className={cn(
        'inline-flex items-center gap-1 hover:text-app-text h-auto px-1 py-0.5',
        className,
      )}
    >
      {children}
      {sorted === 'asc' ? (
        <HugeiconsIcon icon={ArrowUp01Icon} size={12} strokeWidth={1.5} className="text-accent" />
      ) : sorted === 'desc' ? (
        <HugeiconsIcon icon={ArrowDown01Icon} size={12} strokeWidth={1.5} className="text-accent" />
      ) : (
        <HugeiconsIcon
          icon={ArrowUpDownIcon}
          size={12}
          strokeWidth={1.5}
          className="text-app-text-muted"
        />
      )}
    </Button>
  );
}

// --- DataTable component --------------------------------

interface DataTableProps<TData> {
  columns: ColumnDef<TData, unknown>[];
  data: TData[];
  pageSize?: number;
  isLoading?: boolean;
  emptyMessage?: string;
  onRowClick?: (row: TData) => void;
  /** When provided, sorting state is persisted to sessionStorage under this key */
  storageKey?: string;
  /** Column visibility map - hide specific columns by id */
  columnVisibility?: VisibilityState;
}

export function DataTable<TData>({
  columns,
  data,
  pageSize = 50,
  isLoading = false,
  emptyMessage = 'Aucune donnée',
  onRowClick,
  storageKey,
  columnVisibility,
}: DataTableProps<TData>) {
  const tc = useTranslations('common');
  const [sortingLocal, setSortingLocal] = useState<SortingState>([]);
  const [sortingSession, setSortingSession] = useSessionState<SortingState>(
    `table:${storageKey ?? 'default'}:sorting`,
    [],
  );
  const sorting = storageKey ? sortingSession : sortingLocal;
  const setSorting = storageKey ? setSortingSession : setSortingLocal;

  const table = useReactTable({
    data,
    columns,
    state: { sorting, columnVisibility },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize } },
  });

  const pageCount = table.getPageCount();
  const currentPage = table.getState().pagination.pageIndex + 1;

  return (
    <div className="border border-app-border rounded-xl overflow-hidden flex flex-col h-full min-w-0 max-w-[120rem] mx-auto w-full">
      {/* Scrollable table area - thead sticks at top. [&>div]:overflow-visible
          neutralizes the horizontal scroll on shadcn <Table>'s built-in wrapper
          so THIS div is the single scroll container - nested scrollers let the
          inner wrapper get stuck scrolled-right on touch, clipping the first
          column (Nom) on tablets. Child-selector wins specificity over the
          wrapper's own overflow-auto. Barre fine et visible (scrollbar-width natif), pas
          masquee: a 768 px barre depliee, les colonnes Total et Actions des commandes
          etaient hors de vue sans aucun indice de defilement. */}
      <div className="flex-1 min-h-0 overflow-auto [scrollbar-width:thin] [&>div]:overflow-visible">
        <Table className="text-sm min-w-0">
          {/* Sticky Header */}
          <TableHeader className="bg-app-elevated sticky top-0 z-10">
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow
                key={headerGroup.id}
                className="border-b border-app-border shadow-[0_1px_0_0_var(--app-border)]"
              >
                {headerGroup.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    className="h-10 px-3 py-2.5 text-left text-[13px] font-medium normal-case tracking-normal text-app-text-secondary"
                    style={{ width: header.getSize() !== 150 ? header.getSize() : undefined }}
                  >
                    {header.isPlaceholder
                      ? null
                      : flexRender(header.column.columnDef.header, header.getContext())}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>

          {/* Body */}
          <TableBody className="divide-y divide-app-border">
            {isLoading ? (
              // Skeleton rows
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={`skeleton-${String(i)}`}>
                  {columns.map((_, j) => (
                    <TableCell
                      key={`skeleton-cell-${String(i)}-${String(j)}`}
                      className="px-3 py-2.5 text-[13px]"
                    >
                      <div className="animate-pulse bg-app-elevated rounded h-4 w-3/4" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : table.getRowModel().rows.length > 0 ? (
              table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  className={cn(
                    'hover:bg-app-bg transition-colors',
                    onRowClick && 'cursor-pointer',
                  )}
                  onClick={() => onRowClick?.(row.original)}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id} className="px-3 py-2.5 text-[13px]">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              // Empty state
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  className="px-4 py-12 text-center text-app-text-muted"
                >
                  {emptyMessage}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {/* Pagination footer - fixed at bottom, outside scroll */}
      {pageCount > 1 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-2 px-4 py-3 border-t border-app-border">
          <p className="text-xs text-app-text-secondary">
            Page {currentPage} / {pageCount}
          </p>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
              aria-label={tc('previousPage')}
              className="h-11 w-11 p-0"
            >
              <HugeiconsIcon icon={ArrowLeft01Icon} size={16} strokeWidth={1.5} />
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => table.nextPage()}
              disabled={!table.getCanNextPage()}
              aria-label={tc('nextPage')}
              className="h-11 w-11 p-0"
            >
              <HugeiconsIcon icon={ArrowRight01Icon} size={16} strokeWidth={1.5} />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
