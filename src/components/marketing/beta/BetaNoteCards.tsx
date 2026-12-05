'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { HugeiconsIcon } from '@hugeicons/react';
import { useTranslations } from 'next-intl';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { NOTE_ICONS } from './beta-config';

const NOTES = [1, 2, 3, 4, 5] as const;

interface BetaNoteCardsProps {
  labelledBy: string;
  value: number | undefined;
  onChange: (note: number) => void;
}

/** Cinq grandes cartes tactiles (une icone expressive par niveau) et le mot de la note choisie. */
export function BetaNoteCards({ labelledBy, value, onChange }: BetaNoteCardsProps) {
  const t = useTranslations('betaFeedback');
  const reduce = useReducedMotion();
  return (
    <div className="flex flex-col items-center gap-5">
      <RadioGroup
        aria-labelledby={labelledBy}
        value={value ? String(value) : ''}
        onValueChange={(v) => onChange(Number(v))}
        className="w-full grid-cols-5 gap-2 sm:gap-3"
      >
        {NOTES.map((n) => {
          const id = `note-${n}`;
          const word = t(`notes.${n}`);
          return (
            <Label
              key={n}
              htmlFor={id}
              className="flex min-h-[76px] min-w-0 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-1 py-3 text-zinc-500 transition-all hover:-translate-y-0.5 hover:border-zinc-300 hover:text-zinc-950 has-[[data-state=checked]]:border-zinc-900 has-[[data-state=checked]]:bg-zinc-900 has-[[data-state=checked]]:text-zinc-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-zinc-400 motion-reduce:transition-none motion-reduce:hover:translate-y-0 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-50 dark:has-[[data-state=checked]]:border-zinc-50 dark:has-[[data-state=checked]]:bg-zinc-50 dark:has-[[data-state=checked]]:text-zinc-900"
            >
              <RadioGroupItem
                id={id}
                value={String(n)}
                className="sr-only"
                aria-label={t('noteAria', { note: n, word })}
              />
              <HugeiconsIcon icon={NOTE_ICONS[n - 1]} size={30} strokeWidth={1.5} />
              <span aria-hidden="true" className="text-xs font-semibold tabular-nums">
                {n}
              </span>
            </Label>
          );
        })}
      </RadioGroup>
      <div className="flex h-9 items-center justify-center" aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          {value ? (
            <motion.p
              key={value}
              initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduce ? 0.1 : 0.22 }}
              className="text-2xl font-semibold tracking-[-0.02em] text-zinc-950 dark:text-zinc-50"
            >
              {t(`notes.${value}`)}
            </motion.p>
          ) : (
            <motion.p
              key="hint"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="text-sm text-zinc-500 dark:text-zinc-400"
            >
              {t('noteHint')}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
