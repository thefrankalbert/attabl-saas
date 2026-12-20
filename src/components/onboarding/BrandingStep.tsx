'use client';

import { useRef, useState } from 'react';
import { Delete02Icon, ImageUpload01Icon } from '@hugeicons/core-free-icons';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from '@/components/ui/field';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import { useTranslations } from 'next-intl';
import type { OnboardingData } from '@/app/onboarding/page';
import { ColorPickerField } from '@/components/onboarding/ColorPickerField';
import { LogoCropper } from '@/components/onboarding/LogoCropper';
import { useToast } from '@/components/ui/use-toast';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
} from '@/components/ui/empty';
import { cn } from '@/lib/utils';
import { Ico, Row, StepTitle, placeTypeOf } from './onboarding-ui';

interface BrandingStepProps {
  data: OnboardingData;
  updateData: (data: Partial<OnboardingData>) => void;
}

const colorPresets = [
  { name: 'Lime', primary: '#CCFF00', secondary: '#000000' },
  { name: 'Ocean', primary: '#3B82F6', secondary: '#1E3A8A' },
  { name: 'Ruby', primary: '#EF4444', secondary: '#7F1D1D' },
  { name: 'Forest', primary: '#22C55E', secondary: '#14532D' },
  { name: 'Violet', primary: '#A855F7', secondary: '#581C87' },
  { name: 'Sunset', primary: '#F97316', secondary: '#7C2D12' },
  { name: 'Gold', primary: '#EAB308', secondary: '#422006' },
  { name: 'Rose', primary: '#EC4899', secondary: '#831843' },
  { name: 'Teal', primary: '#14B8A6', secondary: '#134E4A' },
  { name: 'Slate', primary: '#64748B', secondary: '#0F172A' },
  { name: 'Coral', primary: '#F97171', secondary: '#FFFFFF' },
  { name: 'Navy', primary: '#1E40AF', secondary: '#DBEAFE' },
  { name: 'Mint', primary: '#34D399', secondary: '#FFFFFF' },
  { name: 'Wine', primary: '#9F1239', secondary: '#FFF1F2' },
  { name: 'Charcoal', primary: '#374151', secondary: '#F3F4F6' },
];

const colorGrid = [
  '#EF4444',
  '#F97316',
  '#EAB308',
  '#22C55E',
  '#14B8A6',
  '#3B82F6',
  '#6366F1',
  '#A855F7',
  '#EC4899',
  '#F43F5E',
  '#DC2626',
  '#EA580C',
  '#CA8A04',
  '#16A34A',
  '#0D9488',
  '#2563EB',
  '#4F46E5',
  '#9333EA',
  '#DB2777',
  '#E11D48',
  '#000000',
  '#374151',
  '#6B7280',
  '#9CA3AF',
  '#FFFFFF',
];

export function BrandingStep({ data, updateData }: BrandingStepProps) {
  const t = useTranslations('onboarding');
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showPickerFor, setShowPickerFor] = useState<'primary' | 'secondary' | null>(null);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    openLogo(e.target.files?.[0]);
  };

  const openLogo = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      toast({
        title: t('logoFileTooLarge'),
        variant: 'destructive',
      });
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    // Un fichier qui n'est pas une image lisible (ex: .txt renomme en .png)
    // ouvrait un cadrage noir dont "Appliquer" ne faisait rien.
    const probe = new Image();
    probe.addEventListener('load', () => setCropSrc(objectUrl));
    probe.addEventListener('error', () => {
      URL.revokeObjectURL(objectUrl);
      toast({ title: t('logoNotImage'), variant: 'destructive' });
    });
    probe.src = objectUrl;
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleCropComplete = (publicUrl: string) => {
    updateData({ logoUrl: publicUrl });
    setCropSrc(null);
  };

  const handleCropCancel = () => {
    setCropSrc(null);
  };

  const handleCropError = (message: string) => {
    toast({
      title: t('uploadError'),
      description: message,
      variant: 'destructive',
    });
  };

  const removeLogo = () => {
    updateData({ logoUrl: '' });
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const isPresetSelected = (preset: (typeof colorPresets)[number]) =>
    data.primaryColor === preset.primary && data.secondaryColor === preset.secondary;
  const presetIndex = colorPresets.findIndex(isPresetSelected);
  const hasPresetMatch = presetIndex >= 0;

  return (
    <>
      {/* Logo Cropper Modal */}
      {cropSrc && (
        <LogoCropper
          imageSrc={cropSrc}
          onComplete={handleCropComplete}
          onCancel={handleCropCancel}
          onError={handleCropError}
        />
      )}

      <StepTitle
        title={t('brandingTitleByType', { type: placeTypeOf(data.establishmentType) })}
        subtitle={t('brandingSubtitle')}
      />

      <FieldGroup className="gap-4">
        {/* eslint-disable-next-line react/forbid-elements -- <input type="file"> is the CLAUDE.md-documented exception (no shadcn equivalent) */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleLogoUpload}
          className="hidden"
        />

        {/* Logo: une seule zone, on y glisse l'image ou on clique */}
        <Field>
          <FieldLabel>{t('logoLabel')}</FieldLabel>
          <Empty
            className={cn(
              'cursor-pointer flex-row flex-wrap justify-between gap-3 border p-3 md:p-3',
              isDragging && 'border-app-text bg-app-hover',
            )}
            onClick={(e) => {
              if (!(e.target as HTMLElement).closest('button')) fileInputRef.current?.click();
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              openLogo(e.dataTransfer.files[0]);
            }}
          >
            <EmptyHeader className="w-auto flex-row items-center gap-3">
              <EmptyMedia variant="icon" className="mb-0">
                {data.logoUrl ? (
                  <Avatar className="size-10 rounded-lg">
                    <AvatarImage src={data.logoUrl} alt={t('logoLabel')} />
                    <AvatarFallback className="rounded-lg">
                      <Ico icon={ImageUpload01Icon} size={20} />
                    </AvatarFallback>
                  </Avatar>
                ) : (
                  <Ico icon={ImageUpload01Icon} size={20} />
                )}
              </EmptyMedia>
              <EmptyDescription>{t('logoMaxSize')}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent className="w-auto flex-row gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11 sm:min-h-0"
                onClick={() => fileInputRef.current?.click()}
              >
                {data.logoUrl ? t('logoChange') : t('logoUpload')}
              </Button>
              {data.logoUrl && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={removeLogo}
                  aria-label={t('logoDelete')}
                  className="min-h-11 min-w-11"
                >
                  <Ico icon={Delete02Icon} />
                </Button>
              )}
            </EmptyContent>
          </Empty>
        </Field>
        <FieldSeparator />

        {/* Palettes (primary + secondary) */}
        <Row label={t('colorPresetsLabel')} hint={t('primaryColorHint')}>
          <RadioGroup
            value={hasPresetMatch ? String(presetIndex) : ''}
            onValueChange={(v) => {
              const preset = colorPresets[Number(v)];
              if (!preset) return;
              updateData({ primaryColor: preset.primary, secondaryColor: preset.secondary });
            }}
            className="flex w-full flex-wrap gap-2"
            aria-label={t('colorPresetsLabel')}
          >
            {colorPresets.map((preset, index) => (
              <RadioGroupItem
                key={preset.name}
                value={String(index)}
                aria-label={preset.name}
                title={preset.name}
                className="h-9 w-9 shrink-0 border-app-border text-transparent shadow-none ring-offset-2 ring-offset-background data-[state=checked]:ring-2 data-[state=checked]:ring-app-text"
                style={{
                  background: `linear-gradient(135deg, ${preset.primary} 50%, ${preset.secondary} 50%)`,
                }}
              />
            ))}
          </RadioGroup>
        </Row>

        {/* Custom colors */}
        <Field>
          <FieldLabel>
            {t('customColorsLabel')}
            {!hasPresetMatch && (
              <span className="ml-1.5 text-xs text-app-text-secondary">
                {t('customColorsActive')}
              </span>
            )}
          </FieldLabel>
          <div className="grid gap-4 sm:grid-cols-2">
            {/* Primary */}
            <ColorPickerField
              id="primaryColor"
              label={t('primaryColor')}
              value={data.primaryColor}
              colors={colorGrid}
              isOpen={showPickerFor === 'primary'}
              onToggle={() => setShowPickerFor(showPickerFor === 'primary' ? null : 'primary')}
              onChange={(v) => updateData({ primaryColor: v })}
              onPick={(v) => {
                updateData({ primaryColor: v });
                setShowPickerFor(null);
              }}
            />

            {/* Secondary */}
            <ColorPickerField
              id="secondaryColor"
              label={t('secondaryColor')}
              value={data.secondaryColor}
              colors={colorGrid}
              isOpen={showPickerFor === 'secondary'}
              onToggle={() => setShowPickerFor(showPickerFor === 'secondary' ? null : 'secondary')}
              onChange={(v) => updateData({ secondaryColor: v })}
              onPick={(v) => {
                updateData({ secondaryColor: v });
                setShowPickerFor(null);
              }}
            />
          </div>
        </Field>
        <FieldSeparator />

        {/* Description */}
        <Field>
          <FieldLabel htmlFor="description">{t('descriptionLabel')}</FieldLabel>
          <Textarea
            id="description"
            placeholder={t('descriptionPlaceholder')}
            value={data.description}
            onChange={(e) => {
              if (e.target.value.length <= 500) {
                updateData({ description: e.target.value });
              }
            }}
            rows={2}
            maxLength={500}
            className="resize-none"
          />
          <FieldDescription className="text-right tabular-nums">
            {t('charCount', { count: data.description.length, max: 500 })}
          </FieldDescription>
        </Field>
      </FieldGroup>
    </>
  );
}
