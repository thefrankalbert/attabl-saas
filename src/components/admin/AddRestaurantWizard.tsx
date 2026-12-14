'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from '@/components/ui/input-group';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowLeft02Icon,
  ArrowRight02Icon,
  Loading03Icon,
  Tick02Icon,
} from '@hugeicons/core-free-icons';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Progress } from '@/components/ui/progress';
import { useTranslations } from 'next-intl';
import { logger } from '@/lib/logger';
import { createRestaurantSchema, ESTABLISHMENT_TYPES } from '@/lib/validations/restaurant.schema';
import type { CreateRestaurantInput } from '@/lib/validations/restaurant.schema';

// --- Slug generator -----------------------------------------
function nameToSlug(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

// --- Type keys (mapped to translation keys) ----------------
const TYPE_KEYS: Record<string, string> = {
  restaurant: 'addRestaurant.typeRestaurant',
  hotel: 'addRestaurant.typeHotel',
  'bar-cafe': 'addRestaurant.typeBarCafe',
  boulangerie: 'addRestaurant.typeBoulangerie',
  'dark-kitchen': 'addRestaurant.typeDarkKitchen',
  'food-truck': 'addRestaurant.typeFoodTruck',
  'quick-service': 'addRestaurant.typeQuickService',
};

const CONTROL = 'flex @md/field-group:w-64! @md/field-group:shrink-0';

/** Ligne du recapitulatif: libelle a gauche, valeur a droite. */
function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <Field orientation="horizontal">
      <FieldTitle className="flex-auto font-normal text-muted-foreground">{label}</FieldTitle>
      <span className="min-w-0 break-all text-right text-sm font-medium">{value}</span>
    </Field>
  );
}

interface AddRestaurantWizardProps {
  onClose: () => void;
  onSuccess: (slug: string) => void;
}

export function AddRestaurantWizard({ onClose, onSuccess }: AddRestaurantWizardProps) {
  const t = useTranslations('admin');
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // Slug d'un etablissement cree SANS essai: il demande un abonnement des le depart.
  const [needsSubscriptionSlug, setNeedsSubscriptionSlug] = useState<string | null>(null);

  // Step 1 data
  const [name, setName] = useState('');
  const [type, setType] = useState<string>('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);

  // --- Validation ------------------------------------------
  const step1Data: CreateRestaurantInput = {
    name,
    type: type as CreateRestaurantInput['type'],
    slug,
  };
  const step1Valid = createRestaurantSchema.safeParse(step1Data).success;

  // --- Auto-slug -------------------------------------------
  const handleNameChange = (value: string) => {
    setName(value);
    if (!slugEdited) {
      setSlug(nameToSlug(value));
    }
  };

  const handleSlugChange = (value: string) => {
    setSlugEdited(true);
    setSlug(value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
  };

  // --- Submit ----------------------------------------------
  const handleSubmit = async () => {
    setLoading(true);
    setError('');

    try {
      const response = await fetch('/api/restaurants/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, type, slug }),
      });

      const data = await response.json();

      if (!response.ok) {
        if (data.error === 'RESTAURANT_NAME_TAKEN') {
          throw new Error(t('addRestaurant.nameTaken'));
        }
        throw new Error(data.error || t('addRestaurant.creationError'));
      }

      if (data.trialMode === 'none') {
        setNeedsSubscriptionSlug(data.slug);
        setLoading(false);
        return;
      }
      onSuccess(data.slug);
    } catch (err) {
      logger.error('Restaurant creation failed', err);
      setError(err instanceof Error ? err.message : t('addRestaurant.unknownError'));
      setLoading(false);
    }
  };

  return (
    // Vraie fenetre de dialogue (shadcn/Radix): role="dialog", aria-modal,
    // piege du focus, fermeture par Echap et bouton Fermer, hauteur bornee qui
    // defile sur un petit telephone (audit d'equipe du 2026-11-27, onboarding
    // #25). Fermeture bloquee pendant la creation.
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !loading) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('addRestaurant.title')}</DialogTitle>
          <DialogDescription>{t('addRestaurant.stepOf', { step, total: 2 })}</DialogDescription>
        </DialogHeader>
        <Progress
          value={step * 50}
          aria-label={t('addRestaurant.stepOf', { step, total: 2 })}
          className="h-1"
        />

        {needsSubscriptionSlug ? (
          <>
            <FieldSet>
              <FieldLegend>{t('addRestaurant.subscriptionNeededTitle')}</FieldLegend>
              <FieldDescription>{t('addRestaurant.subscriptionNeededDesc')}</FieldDescription>
            </FieldSet>
            <DialogFooter>
              <Button onClick={() => onSuccess(needsSubscriptionSlug)} className="min-h-[44px]">
                {t('addRestaurant.subscriptionNeededCta')}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            {step === 1 && (
              <FieldGroup>
                <Field orientation="responsive">
                  <FieldContent className="flex-1">
                    <FieldLabel htmlFor="name">{t('addRestaurant.nameLabel')}</FieldLabel>
                  </FieldContent>
                  <div className={CONTROL}>
                    <Input
                      id="name"
                      value={name}
                      onChange={(e) => handleNameChange(e.target.value)}
                      placeholder={t('addRestaurant.namePlaceholder')}
                      className="h-11"
                    />
                  </div>
                </Field>
                <Field orientation="responsive">
                  <FieldContent className="flex-1">
                    <FieldLabel htmlFor="add-restaurant-type">
                      {t('addRestaurant.typeLabel')}
                    </FieldLabel>
                  </FieldContent>
                  <div className={CONTROL}>
                    <Select value={type} onValueChange={setType}>
                      <SelectTrigger id="add-restaurant-type" className="h-11 w-full">
                        <SelectValue placeholder={t('addRestaurant.typePlaceholder')} />
                      </SelectTrigger>
                      <SelectContent>
                        {ESTABLISHMENT_TYPES.map((estType) => (
                          <SelectItem key={estType} value={estType}>
                            {TYPE_KEYS[estType] ? t(TYPE_KEYS[estType]) : estType}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </Field>
                <Field orientation="responsive">
                  <FieldContent className="flex-1">
                    <FieldLabel htmlFor="slug">{t('addRestaurant.slugLabel')}</FieldLabel>
                  </FieldContent>
                  <div className={CONTROL}>
                    <InputGroup className="h-11">
                      <InputGroupInput
                        id="slug"
                        value={slug}
                        onChange={(e) => handleSlugChange(e.target.value)}
                        placeholder={t('addRestaurant.slugPlaceholder')}
                      />
                      <InputGroupAddon align="inline-end">
                        <InputGroupText>.attabl.com</InputGroupText>
                      </InputGroupAddon>
                    </InputGroup>
                  </div>
                </Field>
              </FieldGroup>
            )}

            {step === 2 && (
              <FieldSet className="gap-0">
                <FieldLegend>{t('addRestaurant.summary')}</FieldLegend>
                <FieldGroup className="gap-3">
                  <SummaryRow label={t('addRestaurant.summaryName')} value={name} />
                  <SummaryRow
                    label={t('addRestaurant.summaryType')}
                    value={TYPE_KEYS[type] ? t(TYPE_KEYS[type]) : type}
                  />
                  <SummaryRow
                    label={t('addRestaurant.summaryAddress')}
                    value={`${slug}.attabl.com`}
                  />
                  <Field>
                    <FieldTitle>{t('addRestaurant.summaryBilling')}</FieldTitle>
                    <FieldDescription>{t('addRestaurant.summaryBillingValue')}</FieldDescription>
                  </Field>
                  {error && (
                    <Alert variant="destructive">
                      <AlertDescription>{error}</AlertDescription>
                    </Alert>
                  )}
                </FieldGroup>
              </FieldSet>
            )}

            <DialogFooter className="gap-2 sm:space-x-0">
              <Button
                variant="outline"
                onClick={step === 1 ? onClose : () => setStep(step - 1)}
                className="min-h-[44px] gap-2"
                disabled={loading}
              >
                {step === 1 ? (
                  t('addRestaurant.cancel')
                ) : (
                  <>
                    <HugeiconsIcon icon={ArrowLeft02Icon} strokeWidth={1.5} size={16} />
                    {t('addRestaurant.back')}
                  </>
                )}
              </Button>

              {step < 2 ? (
                <Button
                  onClick={() => setStep(step + 1)}
                  disabled={!step1Valid}
                  className="min-h-[44px] gap-2"
                >
                  {t('addRestaurant.next')}
                  <HugeiconsIcon icon={ArrowRight02Icon} strokeWidth={1.5} size={16} />
                </Button>
              ) : (
                <Button onClick={handleSubmit} disabled={loading} className="min-h-[44px] gap-2">
                  {loading ? (
                    <>
                      <HugeiconsIcon
                        icon={Loading03Icon}
                        strokeWidth={1.5}
                        size={16}
                        className="animate-spin motion-reduce:animate-none"
                      />
                      {t('addRestaurant.creating')}
                    </>
                  ) : (
                    <>
                      <HugeiconsIcon icon={Tick02Icon} strokeWidth={1.5} size={16} />
                      {t('addRestaurant.create')}
                    </>
                  )}
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
