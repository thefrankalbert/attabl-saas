'use client';

import type { ReactNode } from 'react';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
  icon?: ReactNode;
}

interface BetaChoiceCardsProps<T extends string> {
  name: string;
  /** Nom accessible du groupe (le libelle visible n'etiquette pas un radiogroup). */
  ariaLabel: string;
  value: T | undefined;
  onChange: (value: T) => void;
  options: ChoiceOption<T>[];
  /** Colonnes de la grille, toujours 2 ou 3 : 1 colonne gaspille la hauteur sur mobile. */
  columns: 2 | 3;
  disabled?: boolean;
}

/**
 * Choix en cartes tactiles (RadioGroup shadcn). Le rond du radio est masque :
 * la carte entiere est l'etiquette, la bordure marque la selection.
 */
export function BetaChoiceCards<T extends string>({
  name,
  ariaLabel,
  value,
  onChange,
  options,
  columns,
  disabled,
}: BetaChoiceCardsProps<T>) {
  return (
    <RadioGroup
      aria-label={ariaLabel}
      value={value ?? ''}
      onValueChange={(v) => onChange(v as T)}
      disabled={disabled}
      className={cn('gap-2.5', columns === 3 ? 'grid-cols-3' : 'grid-cols-2')}
    >
      {options.map((o) => {
        const id = `${name}-${o.value}`;
        return (
          <Label
            key={o.value}
            htmlFor={id}
            className="flex min-h-[44px] min-w-0 cursor-pointer flex-col items-start gap-1 rounded-xl border border-zinc-200 bg-white px-3 py-3 text-left text-zinc-950 transition-colors hover:border-zinc-300 has-[[data-state=checked]]:border-zinc-900 has-[[data-state=checked]]:bg-zinc-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50 dark:hover:border-zinc-700 dark:has-[[data-state=checked]]:border-zinc-50 dark:has-[[data-state=checked]]:bg-zinc-900"
          >
            <RadioGroupItem id={id} value={o.value} className="sr-only" />
            {o.icon}
            <span className="break-words text-sm font-semibold leading-tight">{o.label}</span>
            {o.hint && (
              <span className="break-words text-xs font-normal leading-snug text-zinc-500 dark:text-zinc-400">
                {o.hint}
              </span>
            )}
          </Label>
        );
      })}
    </RadioGroup>
  );
}
