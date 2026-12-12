'use client';

import { useFormContext } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import {
  APPAREILS,
  AVIS_PRIX,
  CONTINUERS,
  FREINS,
  type Continuer,
  type ExperienceFormValues,
} from '@/lib/validations/beta-feedback.schema';
import { Input } from '@/components/ui/input';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { BetaChoiceCards } from './BetaChoiceCards';
import { BetaContactFields, FIELD_CLASS, LABEL_CLASS } from './BetaContactFields';
import { BetaFonctionsPicker } from './BetaFonctionsPicker';
import { BetaLongText } from './BetaLongText';
import { BetaNoteCards } from './BetaNoteCards';
import {
  AVIS_PRIX_ICONS,
  BLOCAGES,
  BLOCAGE_ICONS,
  CONTINUER_ICONS,
  FREIN_ICONS,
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
    <div className="flex flex-col gap-2">
      <BetaLongText
        labelledBy={stepTitleId('plait')}
        value={form.watch('ceQuiPlait') ?? ''}
        onChange={(v) =>
          form.setValue('ceQuiPlait', v, { shouldDirty: true, shouldValidate: true })
        }
        max={2000}
        placeholder={t('steps.plait.placeholder')}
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
    <div className="flex flex-col gap-3">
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
      <div className="flex flex-col gap-2">
        <p id="beta-blocage-label" className={LABEL_CLASS}>
          {t('blocage.question')}
        </p>
        <BetaChoiceCards
          name="blocage"
          labelledBy="beta-blocage-label"
          value={blocage}
          onChange={chooseBlocage}
          className="grid-cols-[repeat(2,auto)] sm:grid-cols-2"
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
            <FormItem className="space-y-1">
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

function StepAvenir() {
  const t = useTranslations('betaFeedback');
  const form = useExperienceForm();
  const continuer = form.watch('continuer');
  // Le frein n'a de sens que si la personne ne compte pas (surement) continuer.
  const askFrein = continuer === 'peut_etre' || continuer === 'non';

  function chooseContinuer(c: Continuer) {
    form.setValue('continuer', c, { shouldDirty: true });
    // Elle continue : on ne garde pas un frein choisi avant, devenu cache.
    if (c === 'oui') form.setValue('frein', undefined);
  }

  return (
    <div className="flex flex-col gap-3">
      <BetaChoiceCards
        name="continuer"
        labelledBy={stepTitleId('avenir')}
        value={continuer}
        onChange={chooseContinuer}
        className="grid-cols-3"
        options={CONTINUERS.map((c) => ({
          value: c,
          label: t(`avenir.options.${c}`),
          icon: CONTINUER_ICONS[c],
        }))}
      />
      {/* Place reservee : masque tant que la reponse n'appelle pas de frein, pour que la
          carte ne change pas de hauteur. */}
      <div
        className={askFrein ? 'flex flex-col gap-2' : 'invisible flex flex-col gap-2'}
        aria-hidden={!askFrein}
        inert={!askFrein}
      >
        <p id="beta-frein-label" className={LABEL_CLASS}>
          {t('avenir.frein')}
        </p>
        <BetaChoiceCards
          name="frein"
          labelledBy="beta-frein-label"
          value={form.watch('frein')}
          onChange={(f) => form.setValue('frein', f, { shouldDirty: true })}
          className="grid-cols-2 [&>label:last-child]:col-span-2"
          options={FREINS.map((f) => ({
            value: f,
            label: t(`avenir.freins.${f}`),
            icon: FREIN_ICONS[f],
          }))}
        />
      </div>
    </div>
  );
}

function StepPrix() {
  const t = useTranslations('betaFeedback');
  const form = useExperienceForm();
  return (
    <BetaChoiceCards
      name="avisPrix"
      labelledBy={stepTitleId('prix')}
      value={form.watch('avisPrix')}
      onChange={(a) => form.setValue('avisPrix', a, { shouldDirty: true })}
      className="grid-cols-3 max-[359px]:grid-cols-1"
      options={AVIS_PRIX.map((a) => ({
        value: a,
        label: t(`prix.options.${a}`),
        icon: AVIS_PRIX_ICONS[a],
      }))}
    />
  );
}

/** Qui est la personne, et l'appareil le plus utilise (a cote de son activite). */
function StepVous() {
  const t = useTranslations('betaFeedback');
  const form = useExperienceForm();
  return (
    <BetaContactFields
      extra={
        <FormField
          control={form.control}
          name="appareil"
          render={({ field }) => (
            <FormItem className="space-y-1">
              <FormLabel className={LABEL_CLASS}>{t('device')}</FormLabel>
              <Select value={field.value ?? ''} onValueChange={field.onChange}>
                <FormControl>
                  <SelectTrigger className={FIELD_CLASS}>
                    <SelectValue placeholder={t('devicePlaceholder')} />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {APPAREILS.map((a) => (
                    <SelectItem key={a} value={a} className="min-h-[44px]">
                      {t(`devices.${a}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />
      }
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
    case 'avenir':
      return <StepAvenir />;
    case 'prix':
      return <StepPrix />;
    case 'vous':
      return <StepVous />;
  }
}
