'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { AlertCircleIcon, CheckmarkCircle02Icon } from '@hugeicons/core-free-icons';
import { Item, ItemContent, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';

const TONES = {
  success: { icon: CheckmarkCircle02Icon, className: 'text-status-success' },
  info: { icon: CheckmarkCircle02Icon, className: 'text-status-info' },
  muted: { icon: CheckmarkCircle02Icon, className: 'text-muted-foreground' },
  warning: { icon: AlertCircleIcon, className: 'text-status-warning' },
  error: { icon: AlertCircleIcon, className: 'text-status-error' },
} as const;

export interface ImportResultRow {
  show: boolean;
  tone: keyof typeof TONES;
  label: string;
  /** Liste libre sous le libelle (erreurs par ligne, noms crees). */
  details?: string[];
}

/** Bilan d'un import (Excel ou PDF): une ligne shadcn Item par compteur. */
export function ImportResultList({ rows }: { rows: ImportResultRow[] }) {
  return (
    <ItemGroup className="gap-2">
      {rows
        .filter((row) => row.show)
        .map((row) => (
          <Item key={row.label} role="listitem" variant="outline" size="sm">
            <ItemMedia className={TONES[row.tone].className}>
              <HugeiconsIcon size={16} icon={TONES[row.tone].icon} strokeWidth={1.5} />
            </ItemMedia>
            <ItemContent>
              <ItemTitle className={TONES[row.tone].className}>{row.label}</ItemTitle>
              {row.details && row.details.length > 0 && (
                <ul className="space-y-0.5 text-sm text-muted-foreground">
                  {row.details.map((detail, i) => (
                    <li key={i} className="break-words">
                      {detail}
                    </li>
                  ))}
                </ul>
              )}
            </ItemContent>
          </Item>
        ))}
    </ItemGroup>
  );
}
