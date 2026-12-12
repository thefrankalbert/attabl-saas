'use client';

import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table';
import type { ReportTable } from '@/lib/reports/inventory-report';

export interface ReportTenant {
  name: string;
  logoUrl?: string | null;
  address?: string | null;
  city?: string | null;
  country?: string | null;
  phone?: string | null;
}

interface InventoryReportSheetProps {
  tenant: ReportTenant;
  title: string;
  subtitle: string;
  table: ReportTable;
  orientation: 'portrait' | 'landscape';
}

/**
 * On-screen + print-ready inventory report sheet. Restaurant header (logo, name,
 * address, phone) + generated subtitle, then a clean bordered table. Rendered in
 * fixed black-on-white so it prints identically; the parent scopes @media print
 * to #report-sheet so only this sheet prints (no admin shell).
 */
export function InventoryReportSheet({
  tenant,
  title,
  subtitle,
  table,
  orientation,
}: InventoryReportSheetProps) {
  const t = useTranslations('inventory');
  const addressLine = [tenant.address, tenant.city, tenant.country].filter(Boolean).join(', ');
  const alignClass = (a: 'left' | 'right') => (a === 'right' ? 'text-right' : 'text-left');
  const paperMm = orientation === 'landscape' ? 297 : 210;

  // La feuille garde sa largeur de papier et se reduit pour tenir dans la place
  // disponible (meme principe que StorefrontPhone). `zoom` reduit aussi la hauteur.
  const frameRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const paperPx = (paperMm * 96) / 25.4;
    const update = () => setZoom(frame.clientWidth ? Math.min(1, frame.clientWidth / paperPx) : 1);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [paperMm]);

  return (
    <div ref={frameRef}>
      <div
        id="report-sheet"
        className="mx-auto min-w-min bg-white text-black [zoom:var(--sheet-zoom)] print:min-w-0 print:[zoom:1]"
        style={{ width: `${paperMm}mm`, '--sheet-zoom': zoom } as CSSProperties}
      >
        <div className="report-body p-10">
          {/* Header: restaurant identity left, document meta right */}
          {/* flex-wrap: un nom ou un titre long passe a la ligne sans s'ecraser. */}
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b border-zinc-200 pb-5">
            <div className="flex min-w-[12rem] flex-1 items-center gap-3">
              {tenant.logoUrl && (
                <Image
                  src={tenant.logoUrl}
                  alt=""
                  width={44}
                  height={44}
                  className="h-11 w-11 shrink-0 rounded object-contain"
                  unoptimized
                />
              )}
              <div className="min-w-0">
                <p className="break-words text-[17px] font-bold leading-tight tracking-tight text-zinc-900">
                  {tenant.name}
                </p>
                {addressLine && (
                  <p className="mt-0.5 break-words text-[11px] text-zinc-500">{addressLine}</p>
                )}
                {tenant.phone && <p className="text-[11px] text-zinc-500">{tenant.phone}</p>}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-zinc-500">
                {t('stockReportLabel')}
              </p>
              <p className="mt-1 text-xl font-bold tracking-tight text-zinc-900">{title}</p>
              <p className="mt-1 text-[11px] text-zinc-500">{subtitle}</p>
            </div>
          </div>

          {/* Table - mise en page automatique et nombres sur une ligne: en
              table-fixed + break-words, "4 500 FCFA" se cassait en "450 / 0 /
              FCFA" meme a 1440 px. La feuille entiere est reduite sur petit ecran. */}

          {/* min-w-min: le fond blanc suit un tableau plus large que le papier. */}
          <div className="min-w-min print:min-w-0">
            <Table className="mt-7 w-full text-xs">
              {/* Proportional column widths: the ingredient name gets the most room,
                other text columns a medium share, numeric columns the least. */}
              <colgroup>
                {(() => {
                  const weights = table.columns.map((c, i) =>
                    i === 0 ? 2.4 : c.align === 'right' ? 1 : 1.4,
                  );
                  const sum = weights.reduce((a, b) => a + b, 0);
                  return table.columns.map((c, i) => (
                    <col
                      key={c.key}
                      style={{ width: `${((weights[i] / sum) * 100).toFixed(2)}%` }}
                    />
                  ));
                })()}
              </colgroup>
              {/* Feuille papier: fonds explicites, sinon le theme sombre peint l'en-tete et le corps (texte zinc sur #262626, 1.44:1). */}
              <TableHeader className="bg-zinc-100">
                <TableRow className="border-zinc-200 hover:bg-transparent">
                  {table.columns.map((c) => (
                    <TableHead
                      key={c.key}
                      className={`h-auto px-2 py-2 text-[10px] font-semibold uppercase tracking-[0.06em] text-zinc-600 ${alignClass(c.align)}`}
                    >
                      {c.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody className="bg-white">
                {table.rows.map((row, ri) => (
                  <TableRow key={ri} className="border-zinc-100 hover:bg-transparent">
                    {row.map((cell, ci) => (
                      <TableCell
                        key={ci}
                        className={`px-2 py-2 align-top text-zinc-700 tabular-nums ${
                          table.columns[ci]?.align === 'right'
                            ? 'whitespace-nowrap text-right'
                            : 'break-words text-left'
                        }`}
                      >
                        {cell || '\u00a0'}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
              {table.totals && (
                <TableFooter className="bg-transparent">
                  <TableRow className="border-t-2 border-zinc-900 hover:bg-transparent">
                    {table.totals.map((cell, ci) => (
                      <TableCell
                        key={ci}
                        className={`whitespace-nowrap px-2 py-2 font-bold text-zinc-900 tabular-nums ${alignClass(
                          table.columns[ci]?.align ?? 'left',
                        )}`}
                      >
                        {cell || '\u00a0'}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableFooter>
              )}
            </Table>
          </div>

          {table.rows.length === 0 && (
            <p className="mt-8 text-center text-sm text-zinc-500">{subtitle}</p>
          )}
        </div>
      </div>
    </div>
  );
}
