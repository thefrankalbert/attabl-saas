'use client';

import { Textarea } from '@/components/ui/textarea';

export const TEXTAREA_CLASS =
  'min-h-[76px] resize-y rounded-xl border-zinc-200 bg-white text-base text-zinc-950 focus-visible:border-zinc-400 focus-visible:ring-0 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50';

interface BetaLongTextProps {
  id?: string;
  labelledBy?: string;
  value: string;
  onChange: (value: string) => void;
  max: number;
  placeholder: string;
}

/** Zone de texte avec compteur discret. */
export function BetaLongText({
  id,
  labelledBy,
  value,
  onChange,
  max,
  placeholder,
}: BetaLongTextProps) {
  return (
    <div className="flex flex-col gap-1">
      <Textarea
        id={id}
        aria-labelledby={labelledBy}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={max}
        rows={3}
        placeholder={placeholder}
        className={TEXTAREA_CLASS}
      />
      <p className="text-right text-xs tabular-nums text-zinc-400 dark:text-zinc-500">
        {value.length} / {max}
      </p>
    </div>
  );
}
