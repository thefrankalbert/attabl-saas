'use client';

import type { IconSvgElement } from '@hugeicons/react';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { BetaIconTile } from './BetaIconTile';

interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
  icon: IconSvgElement;
}

interface BetaChoiceCardsProps<T extends string> {
  name: string;
  /** Id de l'element qui nomme le groupe (la question posee a l'ecran). */
  labelledBy: string;
  value: T | undefined;
  onChange: (value: T) => void;
  options: ChoiceOption<T>[];
  /** Classes de la grille (colonnes), a choisir selon le nombre d'options. */
  className?: string;
  /** Posees par FormControl (shadcn) : lient le message d'erreur au groupe. */
  id?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}

/**
 * Choix en cartes tactiles (RadioGroup shadcn) avec tuile d'icone. Le rond du
 * radio est masque : la carte entiere est l'etiquette, la bordure et la tuile
 * pleine marquent la selection.
 */
export function BetaChoiceCards<T extends string>({
  name,
  labelledBy,
  value,
  onChange,
  options,
  className,
  id: groupId,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
}: BetaChoiceCardsProps<T>) {
  return (
    <RadioGroup
      id={groupId}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-invalid={invalid}
      value={value ?? ''}
      onValueChange={(v) => onChange(v as T)}
      className={cn('gap-2', className)}
    >
      {options.map((o) => {
        const id = `${name}-${o.value}`;
        return (
          <Label
            key={o.value}
            htmlFor={id}
            className="group flex min-h-[48px] min-w-0 cursor-pointer items-center gap-2 rounded-xl border border-zinc-200 bg-white p-2 sm:gap-3 text-left text-zinc-950 transition-colors hover:border-zinc-300 hover:bg-zinc-50 has-[[data-state=checked]]:border-zinc-900 has-[[data-state=checked]]:bg-zinc-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50 dark:hover:border-zinc-700 dark:hover:bg-zinc-900 dark:has-[[data-state=checked]]:border-zinc-50 dark:has-[[data-state=checked]]:bg-zinc-900"
          >
            <RadioGroupItem id={id} value={o.value} className="sr-only" />
            <BetaIconTile
              icon={o.icon}
              className="size-8 max-[419px]:hidden group-has-[[data-state=checked]]:border-zinc-900 group-has-[[data-state=checked]]:bg-zinc-900 group-has-[[data-state=checked]]:from-zinc-900 group-has-[[data-state=checked]]:to-zinc-800 group-has-[[data-state=checked]]:text-zinc-50 dark:group-has-[[data-state=checked]]:border-zinc-50 dark:group-has-[[data-state=checked]]:from-zinc-50 dark:group-has-[[data-state=checked]]:to-zinc-200 dark:group-has-[[data-state=checked]]:text-zinc-900"
            />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="whitespace-nowrap text-sm font-semibold leading-tight">
                {o.label}
              </span>
              {o.hint && (
                <span className="hidden break-words text-xs font-normal leading-snug sm:block text-zinc-500 dark:text-zinc-400">
                  {o.hint}
                </span>
              )}
            </span>
          </Label>
        );
      })}
    </RadioGroup>
  );
}
