/**
 * SegmentedControl, from 21st.dev (klyv-ui, id 43309).
 * Adapted from Klyv (https://github.com/Klyv-UI/klyv), (c) 2026 Klyv contributors.
 * MIT License: https://github.com/Klyv-UI/klyv/blob/main/LICENSE
 * Adaptations: project color tokens, shadcn Button, Hugeicons, unused options removed.
 */
'use client';

import { useRef, type KeyboardEvent } from 'react';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: string;
  icon?: IconSvgElement;
  /** Icone seule: le libelle reste lu par les lecteurs d'ecran. */
  iconOnly?: boolean;
}

interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onValueChange: (value: T) => void;
  /** Accessible name for the set. */
  label: string;
  className?: string;
}

/** Radiogroup with roving focus: arrow keys move, only the selected one is a tab stop. */
export function SegmentedControl<T extends string>({
  options,
  value,
  onValueChange,
  label,
  className,
}: SegmentedControlProps<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const move = (event: KeyboardEvent, index: number) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const next = (index + step + options.length) % options.length;
    onValueChange(options[next].value);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn('flex w-full items-center gap-0.5 rounded-full bg-muted p-1', className)}
    >
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <Button
            key={option.value}
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="button"
            variant="ghost"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onValueChange(option.value)}
            onKeyDown={(event) => move(event, index)}
            className={cn(
              'h-auto min-h-11 flex-1 gap-1.5 rounded-full px-3.5 text-[13px] sm:min-h-9',
              option.iconOnly && 'min-h-8 min-w-8 flex-none px-0 sm:min-h-7 sm:min-w-7',
              selected
                ? 'bg-background font-semibold text-foreground shadow-sm hover:bg-background'
                : 'font-medium text-muted-foreground',
            )}
          >
            {option.icon && (
              <HugeiconsIcon icon={option.icon} size={15} strokeWidth={1.5} aria-hidden="true" />
            )}
            {option.iconOnly ? <span className="sr-only">{option.label}</span> : option.label}
          </Button>
        );
      })}
    </div>
  );
}
