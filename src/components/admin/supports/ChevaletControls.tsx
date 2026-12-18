'use client';

import { useId, type ComponentProps, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { UnitInput } from './UnitInput';
import { VersoOptions } from './VersoOptions';
import type { ChevaletConfig, UnitSystem } from '@/types/supports.types';

interface ChevaletControlsProps {
  config: ChevaletConfig;
  unit: UnitSystem;
  onUnitChange: (u: UnitSystem) => void;
  onChange: (patch: Partial<ChevaletConfig>) => void;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <FieldSet className="gap-0">
      <FieldLegend variant="label">{title}</FieldLegend>
      <FieldGroup className="gap-3">{children}</FieldGroup>
    </FieldSet>
  );
}

function VisibleSwitch({
  id,
  label,
  checked,
  onCheckedChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <Field orientation="horizontal">
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
      <FieldLabel htmlFor={id} className="font-normal">
        {label}
      </FieldLabel>
    </Field>
  );
}

function TextField({
  id,
  label,
  ...props
}: { id: string; label: string } & Omit<ComponentProps<typeof Input>, 'id'>) {
  return (
    <Field className="gap-1.5">
      <FieldLabel htmlFor={id} className="text-xs">
        {label}
      </FieldLabel>
      <Input id={id} className="h-8 text-base md:text-xs" {...props} />
    </Field>
  );
}

export function ChevaletControls({ config, unit, onUnitChange, onChange }: ChevaletControlsProps) {
  const t = useTranslations('sidebar.supports');
  const uid = useId();

  return (
    <div className="flex flex-col gap-5 px-4 py-4 h-full">
      {/* Selecteur d'unites */}
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={unit}
        onValueChange={(u) => {
          if (u) onUnitChange(u as UnitSystem);
        }}
        className="self-start"
      >
        {(['cm', 'mm', 'px'] as UnitSystem[]).map((u) => (
          <ToggleGroupItem key={u} value={u} className="px-3 text-xs">
            {u}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>

      {/* Fond */}
      <Section title={t('sectionBackground')}>
        <div className="grid grid-cols-2 gap-3">
          <Field className="gap-1.5">
            <FieldLabel htmlFor={`${uid}-bg`} className="text-xs">
              {t('labelBackground')}
            </FieldLabel>
            <InputGroup className="h-8">
              <InputGroupAddon>
                <span
                  className="size-4 rounded border border-app-border"
                  style={{ backgroundColor: config.background }}
                />
              </InputGroupAddon>
              <InputGroupInput
                id={`${uid}-bg`}
                value={config.background}
                onChange={(e) => onChange({ background: e.target.value })}
                className="text-base md:text-xs font-mono"
              />
            </InputGroup>
          </Field>
          <Field className="gap-1.5">
            <FieldLabel htmlFor={`${uid}-accent`} className="text-xs">
              {t('labelAccent')}
            </FieldLabel>
            <InputGroup className="h-8">
              <InputGroupAddon>
                <span
                  className="size-4 rounded border border-app-border"
                  style={{ backgroundColor: config.accentColor }}
                />
              </InputGroupAddon>
              <InputGroupInput
                id={`${uid}-accent`}
                value={config.accentColor}
                onChange={(e) => onChange({ accentColor: e.target.value })}
                className="text-base md:text-xs font-mono"
              />
            </InputGroup>
          </Field>
        </div>
      </Section>

      {/* Logo */}
      <Section title={t('sectionLogo')}>
        <VisibleSwitch
          id={`${uid}-logo-visible`}
          label={t('labelVisible')}
          checked={config.logo.visible}
          onCheckedChange={(v) => onChange({ logo: { ...config.logo, visible: v } })}
        />
        {config.logo.visible && (
          <div className="grid grid-cols-3 gap-2">
            <UnitInput
              label={t('labelX')}
              valueCm={config.logo.x}
              onChange={(v) => onChange({ logo: { ...config.logo, x: v } })}
              unit={unit}
              maxCm={21.7}
            />
            <UnitInput
              label={t('labelY')}
              valueCm={config.logo.y}
              onChange={(v) => onChange({ logo: { ...config.logo, y: v } })}
              unit={unit}
              maxCm={11}
            />
            <UnitInput
              label={t('labelWidth')}
              valueCm={config.logo.width}
              onChange={(v) => onChange({ logo: { ...config.logo, width: v } })}
              unit={unit}
              minCm={0.5}
              maxCm={10}
            />
          </div>
        )}
      </Section>

      {/* Nom */}
      <Section title={t('sectionName')}>
        <VisibleSwitch
          id={`${uid}-name-visible`}
          label={t('labelVisible')}
          checked={config.name.visible}
          onCheckedChange={(v) => onChange({ name: { ...config.name, visible: v } })}
        />
        {config.name.visible && (
          <div className="space-y-2">
            <TextField
              id={`${uid}-name-text`}
              label={t('labelText')}
              value={config.name.text}
              onChange={(e) => onChange({ name: { ...config.name, text: e.target.value } })}
              maxLength={100}
            />
            <div className="grid grid-cols-3 gap-2">
              <UnitInput
                label={t('labelX')}
                valueCm={config.name.x}
                onChange={(v) => onChange({ name: { ...config.name, x: v } })}
                unit={unit}
              />
              <UnitInput
                label={t('labelY')}
                valueCm={config.name.y}
                onChange={(v) => onChange({ name: { ...config.name, y: v } })}
                unit={unit}
                maxCm={11}
              />
              <TextField
                id={`${uid}-name-size`}
                label={`${t('labelFontSize')} (pt)`}
                type="number"
                value={config.name.fontSize}
                min={6}
                max={72}
                onChange={(e) =>
                  onChange({
                    name: { ...config.name, fontSize: parseInt(e.target.value, 10) || 18 },
                  })
                }
              />
            </div>
          </div>
        )}
      </Section>

      {/* Tagline */}
      <Section title={t('sectionTagline')}>
        <VisibleSwitch
          id={`${uid}-tagline-visible`}
          label={t('labelVisible')}
          checked={config.tagline.visible}
          onCheckedChange={(v) => onChange({ tagline: { ...config.tagline, visible: v } })}
        />
        {config.tagline.visible && (
          <div className="space-y-2">
            <TextField
              id={`${uid}-tagline-text`}
              label={t('labelText')}
              value={config.tagline.text}
              onChange={(e) => onChange({ tagline: { ...config.tagline, text: e.target.value } })}
              maxLength={200}
            />
            <div className="grid grid-cols-3 gap-2">
              <UnitInput
                label={t('labelX')}
                valueCm={config.tagline.x}
                onChange={(v) => onChange({ tagline: { ...config.tagline, x: v } })}
                unit={unit}
              />
              <UnitInput
                label={t('labelY')}
                valueCm={config.tagline.y}
                onChange={(v) => onChange({ tagline: { ...config.tagline, y: v } })}
                unit={unit}
                maxCm={11}
              />
              <TextField
                id={`${uid}-tagline-size`}
                label={`${t('labelFontSize')} (pt)`}
                type="number"
                value={config.tagline.fontSize}
                min={6}
                max={36}
                onChange={(e) =>
                  onChange({
                    tagline: { ...config.tagline, fontSize: parseInt(e.target.value, 10) || 10 },
                  })
                }
              />
            </div>
          </div>
        )}
      </Section>

      {/* QR Code */}
      <Section title={t('sectionQr')}>
        <div className="grid grid-cols-3 gap-2">
          <UnitInput
            label={t('labelX')}
            valueCm={config.qrCode.x}
            onChange={(v) => onChange({ qrCode: { ...config.qrCode, x: v } })}
            unit={unit}
          />
          <UnitInput
            label={t('labelY')}
            valueCm={config.qrCode.y}
            onChange={(v) => onChange({ qrCode: { ...config.qrCode, y: v } })}
            unit={unit}
            maxCm={11}
          />
          <UnitInput
            label={t('labelWidth')}
            valueCm={config.qrCode.width}
            onChange={(v) => onChange({ qrCode: { ...config.qrCode, width: v } })}
            unit={unit}
            minCm={2}
            maxCm={10}
          />
        </div>
      </Section>

      {/* Verso */}
      <Section title={t('sectionVerso')}>
        <VersoOptions value={config.verso} onChange={(v) => onChange({ verso: v })} />
      </Section>
    </div>
  );
}
