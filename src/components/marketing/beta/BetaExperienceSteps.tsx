'use client';

import { useFormContext } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import { APPAREILS, type ExperienceFormValues } from '@/lib/validations/beta-feedback.schema';
import { Input } from '@/components/ui/input';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { BetaChoiceCards } from './BetaChoiceCards';
import { BetaContactFields, FIELD_CLASS, LABEL_CLASS } from './BetaContactFields';
import { BetaFonctionsPicker } from './BetaFonctionsPicker';
import { BetaLongText } from './BetaLongText';
import { BetaNoteCards } from './BetaNoteCards';
import {
  APPAREIL_ICONS,
  BLOCAGES,
  BLOCAGE_ICONS,
  blocageFromGravite,
  graviteFromBlocage,
  type Blocage,
  type ExperienceStep,
} from './beta-config';

/**
 * Id du titre d'une etape : il nomme le groupe de reponses (aria-labelledby). Un id par
 * etape, car toutes les etapes restent montees (empilees, voir BetaExperienceForm).
 */
export function stepTitleId(step: ExperienceStep): string {
  return `beta-step-title-${step}`;
}
const PLAIT_SUGGESTIONS = ['simple', 'qr', 'caisse', 'rapports'] as const;

function useExperienceForm() {
  return useFormContext<ExperienceFormValues>();
}

/** Message d'un champ de texte libre : il vit hors FormField, donc affiche a part. */
function TextError({ name }: { name: 'ceQuiPlait' | 'ceQuiCoince' }) {
  const message = useExperienceForm().formState.errors[name]?.message;
  if (!message) return null;
  return (
    <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">
      {message}
    </p>
  );
}

function StepNote() {
  const form = useExperienceForm();
  return (
    <BetaNoteCards
      labelledBy={stepTitleId('note')}
      value={form.watch('noteGlobale')}
      onChange={(n) => form.setValue('noteGlobale', n, { shouldDirty: true })}
    />
  );
}

function StepFonctions() {
  const form = useExperienceForm();
  return (
    <BetaFonctionsPicker
      labelledBy={stepTitleId('fonctions')}
      value={form.watch('fonctionsTestees') ?? []}
      onChange={(v) => form.setValue('fonctionsTestees', v, { shouldDirty: true })}
    />
  );
}

function StepPlait() {
  const t = useTranslations('betaFeedback');
  const form = useExperienceForm();
  return (
    <div className="flex flex-col gap-3">
      <BetaLongText
        labelledBy={stepTitleId('plait')}
        value={form.watch('ceQuiPlait') ?? ''}
        onChange={(v) =>
          form.setValue('ceQuiPlait', v, { shouldDirty: true, shouldValidate: true })
        }
        max={2000}
        placeholder={t('steps.plait.placeholder')}
        suggestionsLabel={t('steps.plait.suggestionsLabel')}
        suggestions={PLAIT_SUGGESTIONS.map((k) => t(`steps.plait.suggestions.${k}`))}
      />
      <TextError name="ceQuiPlait" />
    </div>
  );
}

function StepCoince() {
  const t = useTranslations('betaFeedback');
  const form = useExperienceForm();
  const blocage = blocageFromGravite(form.watch('gravite'));

  function chooseBlocage(b: Blocage) {
    form.setValue('gravite', graviteFromBlocage(b), { shouldDirty: true });
    // Pas de blocage : l'ecran n'a plus de sens, on ne garde pas une saisie cachee.
    if (b === 'non') form.setValue('ecran', '');
  }

  return (
    <div className="flex flex-col gap-6">
      <BetaLongText
        labelledBy={stepTitleId('coince')}
        value={form.watch('ceQuiCoince') ?? ''}
        onChange={(v) =>
          form.setValue('ceQuiCoince', v, { shouldDirty: true, shouldValidate: true })
        }
        max={2000}
        placeholder={t('steps.coince.placeholder')}
      />
      <TextError name="ceQuiCoince" />
      <div className="flex flex-col gap-3">
        <p id="beta-blocage-label" className={LABEL_CLASS}>
          {t('blocage.question')}
        </p>
        <BetaChoiceCards
          name="blocage"
          labelledBy="beta-blocage-label"
          value={blocage}
          onChange={chooseBlocage}
          className="grid-cols-1 sm:grid-cols-2"
          options={BLOCAGES.map((b) => ({
            value: b,
            label: t(`blocage.options.${b}`),
            hint: t(`blocage.hints.${b}`),
            icon: BLOCAGE_ICONS[b],
          }))}
        />
      </div>
      {/* Place reservee : masque sans blocage, pour que la carte ne change pas de hauteur. */}
      <div
        className={blocage === 'non' ? 'invisible' : undefined}
        aria-hidden={blocage === 'non'}
        inert={blocage === 'non'}
      >
        <FormField
          control={form.control}
          name="ecran"
          render={({ field }) => (
            <FormItem className="space-y-2">
              <FormLabel className={LABEL_CLASS}>{t('blocage.screen')}</FormLabel>
              <FormControl>
                <Input
                  {...field}
                  value={field.value ?? ''}
                  maxLength={120}
                  placeholder={t('blocage.screenPlaceholder')}
                  className={FIELD_CLASS}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      </div>
    </div>
  );
}

function StepAppareil() {
  const t = useTranslations('betaFeedback');
  const form = useExperienceForm();
  return (
    <BetaChoiceCards
      name="appareil"
      labelledBy={stepTitleId('appareil')}
      value={form.watch('appareil')}
      onChange={(a) => form.setValue('appareil', a, { shouldDirty: true })}
      className="grid-cols-1 sm:grid-cols-2"
      options={APPAREILS.map((a) => ({
        value: a,
        label: t(`devices.${a}`),
        icon: APPAREIL_ICONS[a],
      }))}
    />
  );
}

/** L'ecran de reponse de chaque etape du parcours "Mon experience". */
export function ExperienceStepBody({ step }: { step: ExperienceStep }) {
  switch (step) {
    case 'note':
      return <StepNote />;
    case 'fonctions':
      return <StepFonctions />;
    case 'plait':
      return <StepPlait />;
    case 'coince':
      return <StepCoince />;
    case 'appareil':
      return <StepAppareil />;
    case 'vous':
      return <BetaContactFields />;
  }
}
