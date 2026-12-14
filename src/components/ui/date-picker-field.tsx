'use client';

import { useState } from 'react';
import { format, parse, isValid } from 'date-fns';
import { fr, enUS, type DayPickerLocale } from 'react-day-picker/locale';
import { Calendar03Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useLocale, useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

interface DatePickerFieldProps {
  value: string; // ISO date string "YYYY-MM-DD" or ""
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  id?: string;
}

const localeMap: Record<string, DayPickerLocale> = { fr, en: enUS };

export function DatePickerField({
  value,
  onChange,
  placeholder,
  className,
  id,
}: DatePickerFieldProps) {
  const [open, setOpen] = useState(false);
  const locale = useLocale();
  const t = useTranslations('common');
  const dateFnsLocale = localeMap[locale] || localeMap[locale.split('-')[0]] || enUS;

  const selected = value ? parse(value, 'yyyy-MM-dd', new Date()) : undefined;
  const isSelectedValid = selected && isValid(selected);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          variant="outline"
          className={cn(
            'w-full justify-start text-left font-normal min-h-[44px] touch-manipulation',
            !isSelectedValid && 'text-neutral-500',
            className,
          )}
        >
          <HugeiconsIcon icon={Calendar03Icon} strokeWidth={1.5} className="mr-2 h-4 w-4" />
          {isSelectedValid
            ? format(selected, 'PPP', { locale: dateFnsLocale })
            : (placeholder ?? t('pickDate'))}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={isSelectedValid ? selected : undefined}
          onSelect={(day) => {
            if (day) {
              onChange(format(day, 'yyyy-MM-dd'));
            } else {
              onChange('');
            }
            setOpen(false);
          }}
          locale={dateFnsLocale}
          classNames={{
            // Dans ce projet bg-accent et bg-primary pointent tous deux vers --app-accent:
            // sans ce style, "aujourd'hui" aurait le meme aplat plein que la date choisie.
            today: 'rounded-md bg-app-elevated text-app-text data-[selected=true]:rounded-none',
            day_button:
              'dark:hover:text-app-text dark:hover:data-[selected-single=true]:text-primary-foreground',
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
