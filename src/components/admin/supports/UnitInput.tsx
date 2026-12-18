'use client';

import { useId } from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { Field, FieldLabel } from '@/components/ui/field';
import type { UnitSystem } from '@/types/supports.types';

function cmToUnit(cm: number, unit: UnitSystem): number {
  if (unit === 'mm') return Math.round(cm * 10 * 100) / 100;
  if (unit === 'px') return Math.round(cm * 118.11);
  return Math.round(cm * 100) / 100;
}

function unitToCm(value: number, unit: UnitSystem): number {
  if (unit === 'mm') return value / 10;
  if (unit === 'px') return value / 118.11;
  return value;
}

interface UnitInputProps {
  label: string;
  valueCm: number;
  onChange: (valueCm: number) => void;
  unit: UnitSystem;
  minCm?: number;
  maxCm?: number;
  step?: number;
  className?: string;
}

export function UnitInput({
  label,
  valueCm,
  onChange,
  unit,
  minCm = 0,
  maxCm = 21.7,
  step,
  className,
}: UnitInputProps) {
  const inputId = useId();
  const displayValue = cmToUnit(valueCm, unit);
  const displayMin = cmToUnit(minCm, unit);
  const displayMax = cmToUnit(maxCm, unit);

  const displayStep =
    step !== undefined ? cmToUnit(step, unit) : unit === 'px' ? 1 : unit === 'mm' ? 0.5 : 0.1;

  return (
    <Field className={cn('gap-1.5', className)}>
      <FieldLabel htmlFor={inputId} className="text-xs">
        {label}
      </FieldLabel>
      <Input
        id={inputId}
        type="number"
        value={displayValue}
        min={displayMin}
        max={displayMax}
        step={displayStep}
        onChange={(e) => {
          const raw = parseFloat(e.target.value);
          if (!isNaN(raw)) {
            onChange(unitToCm(raw, unit));
          }
        }}
        className="h-8 text-base md:text-xs font-mono"
      />
    </Field>
  );
}
