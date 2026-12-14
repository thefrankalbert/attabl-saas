'use client';

import type { ReactNode } from 'react';

import { Field, FieldContent, FieldDescription, FieldLabel } from '@/components/ui/field';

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
