'use client';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';

/** Classe unique d'une puce de filtre des pages admin (liste, journal): meme rendu partout. */
export const FILTER_CHIP_CLS =
  'flex-none gap-1.5 border-app-border px-3 text-[13px] hover:bg-app-hover hover:text-app-text data-[state=on]:bg-app-elevated data-[state=on]:text-app-text';

interface FilterChipOption<T extends string> {
  value: T;
  label: string;
  /** Compteur exact, a fournir seulement quand toute la liste est en memoire. */
  count?: number;
  /** Alerte: libelle teinte (tokens status-*) tant que la puce est inactive et que le compteur est positif. */
  tone?: 'error' | 'warning';
}

const TONE_CLS = {
  error: 'text-status-error group-data-[state=on]:text-app-text',
  warning: 'text-status-warning group-data-[state=on]:text-app-text',
} as const;

interface FilterChipsProps<T extends string> {
  options: FilterChipOption<T>[];
  /** Puces actives: vide = aucun filtre = tout est affiche. */
  value: T[];
  onChange: (next: T[]) => void;
  ariaLabel: string;
  /** Libelle du bouton "Effacer", visible seulement quand une puce est active. */
  clearLabel?: string;
}

/** Puces de filtre combinables (ToggleGroup `multiple`). */
export function FilterChips<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  clearLabel,
}: FilterChipsProps<T>) {
  return (
    <div className="flex min-w-0 items-center gap-1">
      {/* ScrollArea shadcn (barre visible): quand la barre laterale depliee reduit la
          place, les puces defilent avec un indicateur au lieu d'etre coupees net. */}
      <ScrollArea type="auto" className="min-w-0 pb-3">
        <ToggleGroup
          type="multiple"
          variant="outline"
          size="sm"
          value={value}
          onValueChange={(next) => onChange(next as T[])}
          aria-label={ariaLabel}
          className="w-max"
        >
          {options.map(({ value: optionValue, label, count, tone }) => (
            <ToggleGroupItem
              key={optionValue}
              value={optionValue}
              className={cn('group', FILTER_CHIP_CLS)}
            >
              <span className={cn(tone && count && count > 0 ? TONE_CLS[tone] : undefined)}>
                {label}
              </span>
              {count !== undefined && (
                <Badge variant="secondary" className="px-1.5 py-0 text-[11px] tabular-nums">
                  {count}
                </Badge>
              )}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <ScrollBar orientation="horizontal" />
      </ScrollArea>
      {clearLabel && value.length > 0 && (
        <Button variant="ghost" size="sm" className="shrink-0" onClick={() => onChange([])}>
          {clearLabel}
        </Button>
      )}
    </div>
  );
}
