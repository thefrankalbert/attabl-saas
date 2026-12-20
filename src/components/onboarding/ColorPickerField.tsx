'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { HexColorPicker } from 'react-colorful';
import { cn } from '@/lib/utils';

import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';

/** Meme format que le schema serveur (onboarding.schema.ts): #RGB ou #RRGGBB. */
const HEX_COLOR = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/;

interface ColorPickerFieldProps {
  /** htmlFor / id of the text input */
  id: string;
  /** Field label (already translated) */
  label: string;
  /** Current hex value */
  value: string;
  /** Swatch palette to pick from */
  colors: readonly string[];
  /** Whether the swatch grid is open */
  isOpen: boolean;
  /** Toggle the swatch grid open/closed */
  onToggle: () => void;
  /** Free text (hex) edit */
  onChange: (value: string) => void;
  /** Pick a color from the grid (also closes the grid) */
  onPick: (value: string) => void;
}

/**
 * A single tenant-branding color field: swatch toggle + hex input + palette grid.
 * Extracted from BrandingStep where primary and secondary colors shared identical
 * markup. Inline background-color styles are intentional here (dynamic tenant colors,
 * sanctioned by the frontend styling rules).
 */
export function ColorPickerField({
  id,
  label,
  value,
  colors,
  isOpen,
  onToggle,
  onChange,
  onPick,
}: ColorPickerFieldProps) {
  const t = useTranslations('onboarding');
  // Texte en cours de frappe: tant qu'il n'est pas une couleur valide, il reste
  // ici et n'atteint ni le brouillon ni l'enregistrement.
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? value;
  const invalid = draft !== null && !HEX_COLOR.test(draft);
  const errorId = `${id}-error`;

  const handleText = (text: string) => {
    setDraft(text);
    if (HEX_COLOR.test(text)) onChange(text);
  };

  return (
    <Field className="gap-2">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Popover
        open={isOpen}
        onOpenChange={(open) => {
          if (open !== isOpen) onToggle();
        }}
      >
        <InputGroup className="h-11">
          <InputGroupAddon>
            <PopoverTrigger asChild>
              <InputGroupButton
                size="icon-sm"
                aria-label={t('colorPickerToggle')}
                className="border"
                style={{ backgroundColor: value }}
              />
            </PopoverTrigger>
          </InputGroupAddon>
          <InputGroupInput
            id={id}
            type="text"
            value={shown}
            maxLength={7}
            aria-invalid={invalid}
            aria-describedby={invalid ? errorId : undefined}
            onChange={(e) => handleText(e.target.value)}
            onBlur={() => setDraft(null)}
            className="font-mono uppercase"
          />
        </InputGroup>
        <PopoverContent
          align="start"
          className="grid w-56 grid-cols-7 justify-items-center gap-1.5 p-2.5"
        >
          {/* Palette libre (react-colorful), au-dessus des couleurs proposees. */}
          <HexColorPicker
            color={HEX_COLOR.test(value) ? value : '#000000'}
            onChange={(color) => {
              setDraft(null);
              onChange(color);
            }}
            className="col-span-7"
            style={{ width: '100%', height: 112 }}
          />
          {colors.map((color) => (
            <Button
              key={color}
              type="button"
              variant="outline"
              size="icon"
              aria-label={color}
              aria-pressed={value === color}
              onClick={() => {
                setDraft(null);
                onPick(color);
              }}
              className={cn(
                'size-6 rounded-md',
                value === color && 'ring-2 ring-ring ring-offset-2',
              )}
              style={{ backgroundColor: color }}
            />
          ))}
        </PopoverContent>
      </Popover>
      {invalid && (
        <FieldError id={errorId} className="text-xs">
          {t('colorInvalid')}
        </FieldError>
      )}
    </Field>
  );
}
