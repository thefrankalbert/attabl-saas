'use client';

import { Button } from '@/components/ui/button';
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
  /** Phrases cliquables qui s'ajoutent au texte (aide a demarrer). */
  suggestions?: string[];
  suggestionsLabel?: string;
}

/** Zone de texte avec compteur discret et suggestions cliquables facultatives. */
export function BetaLongText({
  id,
  labelledBy,
  value,
  onChange,
  max,
  placeholder,
  suggestions = [],
  suggestionsLabel,
}: BetaLongTextProps) {
  function add(s: string) {
    const next = value.trim() ? `${value.trim()}\n${s}` : s;
    if (next.length <= max) onChange(next);
  }
  const remaining = suggestions.filter((s) => !value.includes(s));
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
      {remaining.length > 0 && (
        <div className="flex flex-col gap-1">
          {suggestionsLabel && (
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {suggestionsLabel}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            {remaining.map((s) => (
              <Button
                key={s}
                type="button"
                variant="outline"
                onClick={() => add(s)}
                className="h-auto min-h-[44px] whitespace-normal rounded-xl border-zinc-200 px-3 py-1 text-left text-xs sm:text-[13px] font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
              >
                {s}
              </Button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
