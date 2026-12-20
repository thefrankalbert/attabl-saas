'use client';

import { useState, useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { isEnterToSubmit } from '@/lib/utils/enter-key';

// --- Types ---------------------------------------------

interface ColorPickerProps {
  value: string;
  onChange: (color: string) => void;
  label?: string;
  presets?: string[];
  disabled?: boolean;
}

// --- Constants -----------------------------------------

const DEFAULT_PRESETS: string[] = [
  '#000000',
  '#FFFFFF',
  '#1a1a2e',
  '#e74c3c',
  '#3498db',
  '#2ecc71',
  '#f39c12',
  '#9b59b6',
  '#1abc9c',
  '#e67e22',
];

// --- Helpers -------------------------------------------

const HEX_REGEX = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/;

function isValidHex(value: string): boolean {
  return HEX_REGEX.test(value);
}

function normalizeHex(value: string): string {
  const cleaned = value.startsWith('#') ? value : `#${value}`;
  return cleaned.toLowerCase();
}

// --- Component -----------------------------------------

export function ColorPicker({
  value,
  onChange,
  label,
  presets = DEFAULT_PRESETS,
  disabled = false,
}: ColorPickerProps) {
  const t = useTranslations('qrCodes');
  const [hexInput, setHexInput] = useState(value);

  // Mirror the latest local input so the sync effect can read it without
  // depending on it (which would re-run the effect on every keystroke).
  const hexInputRef = useRef(hexInput);
  hexInputRef.current = hexInput;

  // Keep the hex text field in sync when `value` changes from OUTSIDE this
  // control (loading a saved design, template accent update, preset click).
  // Skip our own live-commit echo: when the incoming value already matches the
  // normalized local input, re-seeding would yank the caret to the end and make
  // mid-string editing impossible.
  useEffect(() => {
    if (normalizeHex(hexInputRef.current) !== value) {
      setHexInput(value);
    }
  }, [value]);

  const handleHexBlur = () => {
    const normalized = normalizeHex(hexInput);
    if (isValidHex(normalized)) {
      onChange(normalized);
    } else {
      setHexInput(value);
    }
  };

  const handleHexChange = (newValue: string) => {
    setHexInput(newValue);
    // Commit live as soon as the typed value is a complete valid hex - no need to
    // blur to apply it. Incomplete/invalid input just stays local (see isInvalid).
    const normalized = normalizeHex(newValue);
    if (isValidHex(normalized)) {
      onChange(normalized);
    }
  };

  // Inline validity for the hex field: flag a non-empty value that is not a valid
  // hex, instead of silently reverting only on blur.
  const isInvalid = hexInput.trim() !== '' && !isValidHex(normalizeHex(hexInput));

  const handlePresetClick = (preset: string) => {
    onChange(preset);
    setHexInput(preset);
  };

  const handleNativeChange = (newColor: string) => {
    onChange(newColor);
    setHexInput(newColor);
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          className="h-11 w-full justify-start gap-3 px-3"
        >
          <span
            aria-hidden="true"
            className="h-6 w-6 shrink-0 rounded-full border border-app-border"
            style={{ backgroundColor: value }}
          />
          <span className="min-w-0 truncate text-sm font-medium text-app-text">{label}</span>
          <span className="ml-auto font-mono text-xs uppercase text-app-text-muted">{value}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64">
        {/* Preset Swatches */}
        <div className="flex flex-wrap gap-2 mb-3">
          {presets.map((preset) => (
            <Button
              key={preset}
              variant="ghost"
              onClick={() => handlePresetClick(preset)}
              className={`
              h-6 w-6 rounded-full border border-app-border px-0 py-0
              transition-all duration-150
              ${
                value.toLowerCase() === preset.toLowerCase()
                  ? 'ring-2 ring-offset-2 ring-app-text'
                  : 'hover:scale-110'
              }
            `}
              style={{ backgroundColor: preset }}
              aria-label={t('colorPreset', { color: preset })}
              aria-pressed={value.toLowerCase() === preset.toLowerCase()}
              title={preset}
            />
          ))}
        </div>

        {/* Native Color Input + Hex Text Input */}
        <div className="flex items-center gap-2">
          {/* eslint-disable-next-line react/forbid-elements -- <input type="color"> is the CLAUDE.md-documented exception (no shadcn equivalent) */}
          <input
            type="color"
            value={value}
            onChange={(e) => handleNativeChange(e.target.value)}
            className="h-8 w-8 rounded-lg border border-app-border cursor-pointer p-0.5"
            aria-label={t('colorPickerLabel')}
          />
          <Input
            type="text"
            value={hexInput}
            onChange={(e) => handleHexChange(e.target.value)}
            onBlur={handleHexBlur}
            onKeyDown={(e) => {
              if (isEnterToSubmit(e)) {
                handleHexBlur();
              }
            }}
            placeholder="#000000"
            className={cn(
              'flex-1 font-mono text-base md:text-sm',
              isInvalid && 'border-status-error focus-visible:border-status-error',
            )}
            maxLength={7}
            aria-invalid={isInvalid}
            aria-label={t('hexValueLabel')}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}
