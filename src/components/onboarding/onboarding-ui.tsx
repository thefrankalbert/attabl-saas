'use client';

import type { ReactNode } from 'react';
import { ArrowDown01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { useTranslations } from 'next-intl';
import { WheelPicker, WheelPickerWrapper } from '@ncdai/react-wheel-picker';
import '@ncdai/react-wheel-picker/style.css';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Field, FieldContent, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';

/** Hugeicons icon at the project stroke (1.5). */
export function Ico({
  icon,
  size = 16,
  className,
}: {
  icon: IconSvgElement;
  size?: number;
  className?: string;
}) {
  return (
    <HugeiconsIcon
      icon={icon}
      size={size}
      strokeWidth={1.5}
      className={className}
      aria-hidden="true"
    />
  );
}

/** Title block of a step. The h1 is the screen heading. */
export function StepTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mb-8 grid gap-1">
      <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
      <p className="text-sm text-app-text-secondary">{subtitle}</p>
    </div>
  );
}

/** Settings row (shadcn Field responsive): label left, control sized to its content on the right. */
export function Row({
  label,
  hint,
  htmlFor,
  labelId,
  children,
}: {
  label: string;
  hint?: string;
  htmlFor?: string;
  /** Id du libelle, pour un groupe de boutons qui s'y rattache par aria-labelledby. */
  labelId?: string;
  children: ReactNode;
}) {
  return (
    <Field orientation="responsive">
      <FieldContent className="flex-1">
        <FieldLabel id={labelId} htmlFor={htmlFor}>
          {label}
        </FieldLabel>
        {hint ? <FieldDescription>{hint}</FieldDescription> : null}
      </FieldContent>
      <div className="flex @md/field-group:w-64! @md/field-group:shrink-0">{children}</div>
    </Field>
  );
}

export type PickerUnit = 'table' | 'room' | 'seat' | 'register';

/** iOS-style wheel inside a popover (@ncdai/react-wheel-picker) for counts. */
export function CountPicker({
  id,
  value,
  min,
  max,
  unitKey,
  onChange,
  ariaLabel,
}: {
  id: string;
  value: number;
  min: number;
  max: number;
  unitKey: PickerUnit;
  onChange: (v: number) => void;
  ariaLabel?: string;
}) {
  const t = useTranslations('onboarding');
  const options = Array.from({ length: max - min + 1 }, (_, i) => ({
    value: String(min + i),
    label: String(min + i),
  }));
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          id={id}
          variant="outline"
          aria-label={ariaLabel}
          aria-describedby={`${id}-value`}
          className="min-h-11 w-full justify-between font-normal tabular-nums"
        >
          <span id={`${id}-value`}>
            {value}{' '}
            <span className="text-app-text-muted">
              {t(`pickerUnit.${unitKey}`, { count: value })}
            </span>
          </span>
          <Ico icon={ArrowDown01Icon} className="text-app-text-muted" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-56 p-2">
        <WheelPickerWrapper className="rounded-md">
          <WheelPicker
            options={options}
            value={String(value)}
            onValueChange={(v) => onChange(Number(v))}
            optionItemHeight={36}
            visibleCount={12}
            classNames={{
              optionItem: 'text-app-text-muted tabular-nums',
              highlightWrapper: 'rounded-md bg-app-elevated text-app-text font-medium',
            }}
          />
        </WheelPickerWrapper>
      </PopoverContent>
    </Popover>
  );
}

/** Switch and its label side by side. */
export function InlineSwitch({
  id,
  label,
  checked,
  onChange,
  className,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  className?: string;
}) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
      <Label htmlFor={id} className="text-sm font-normal">
        {label}
      </Label>
    </div>
  );
}

const PLACE_TYPES = ['restaurant', 'hotel', 'bar', 'cafe', 'fastfood'];

/** Establishment type narrowed to the ICU `select` values of the *ByType titles (unknown -> other). */
export function placeTypeOf(type: string | undefined): string {
  return type && PLACE_TYPES.includes(type) ? type : 'other';
}
