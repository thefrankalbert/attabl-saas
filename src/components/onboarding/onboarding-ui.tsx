'use client';

import { useState, type ReactNode } from 'react';
import { MinusSignIcon, PlusSignIcon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { useTranslations } from 'next-intl';

import { cn } from '@/lib/utils';
import { Field, FieldContent, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Label } from '@/components/ui/label';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from '@/components/ui/input-group';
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

/**
 * Nombre (tables, chambres, places, caisses) : boutons - et + et saisie au clavier
 * (shadcn InputGroup). Remplace la roulette en popover (defauts 5 et 25, 18/12) :
 * on ne pouvait ni taper 40 ni utiliser les fleches.
 */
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
  const tc = useTranslations('common');
  // Brouillon : laisse taper "4" puis "0" sans que le 4 soit borne entre-temps.
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const unit = t(`pickerUnit.${unitKey}`, { count: value });
  return (
    <InputGroup className="h-11">
      <InputGroupAddon align="inline-start">
        <InputGroupButton
          size="icon-sm"
          className="size-11"
          aria-label={`${tc('decrease')} - ${ariaLabel ?? unit}`}
          disabled={value <= min}
          onClick={() => onChange(clamp(value - 1))}
        >
          <Ico icon={MinusSignIcon} />
        </InputGroupButton>
      </InputGroupAddon>
      <InputGroupInput
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        aria-label={ariaLabel}
        value={draft ?? String(value)}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = Number.parseInt(e.target.value, 10);
          if (!Number.isNaN(n) && n >= min && n <= max) onChange(n);
        }}
        onBlur={() => {
          const n = Number.parseInt(draft ?? '', 10);
          if (draft !== null && !Number.isNaN(n)) onChange(clamp(n));
          setDraft(null);
        }}
        className="min-w-0 pr-0 text-right tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <InputGroupAddon align="inline-end">
        <InputGroupText className="text-app-text-muted">{unit}</InputGroupText>
        <InputGroupButton
          size="icon-sm"
          className="size-11"
          aria-label={`${tc('increase')} - ${ariaLabel ?? unit}`}
          disabled={value >= max}
          onClick={() => onChange(clamp(value + 1))}
        >
          <Ico icon={PlusSignIcon} />
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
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
