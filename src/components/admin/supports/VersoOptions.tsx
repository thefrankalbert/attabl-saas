'use client';

import { useTranslations } from 'next-intl';
import { Field, FieldLabel } from '@/components/ui/field';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import type { VersoMode } from '@/types/supports.types';

interface VersoOptionsProps {
  value: VersoMode;
  onChange: (value: VersoMode) => void;
}

const OPTIONS: { value: VersoMode; labelKey: string }[] = [
  { value: 'none', labelKey: 'versoNone' },
  { value: 'logo', labelKey: 'versoLogo' },
  { value: 'mirror', labelKey: 'versoMirror' },
];

export function VersoOptions({ value, onChange }: VersoOptionsProps) {
  const t = useTranslations('sidebar.supports');

  return (
    <RadioGroup value={value} onValueChange={(v) => onChange(v as VersoMode)}>
      {OPTIONS.map((opt) => (
        <Field key={opt.value} orientation="horizontal">
          <RadioGroupItem id={`verso-${opt.value}`} value={opt.value} />
          <FieldLabel htmlFor={`verso-${opt.value}`} className="cursor-pointer font-normal">
            {t(opt.labelKey)}
          </FieldLabel>
        </Field>
      ))}
    </RadioGroup>
  );
}
