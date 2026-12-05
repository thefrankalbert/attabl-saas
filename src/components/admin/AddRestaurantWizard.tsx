'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
  Building03Icon,
  Loading03Icon,
  SparklesIcon,
  Tick02Icon,
} from '@hugeicons/core-free-icons';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Progress } from '@/components/ui/progress';
import { IconTile } from '@/components/admin/dashboard/IconTile';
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
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[90dvh] gap-0 overflow-y-auto p-0"
      >
        {/* Header */}
        <div className="border-b border-app-border px-6 pt-6 pb-4">
          <div className="flex items-center gap-3">
            <IconTile icon={Building03Icon} />
            <div>
              <DialogTitle className="text-lg font-bold text-app-text">
                {t('addRestaurant.title')}
              </DialogTitle>
              <p className="text-xs text-app-text-muted">
                {t('addRestaurant.stepOf', { step, total: 2 })}
              </p>
            </div>
          </div>

          {/* Progress bar */}
          <Progress
            value={step * 50}
            aria-label={t('addRestaurant.stepOf', { step, total: 2 })}
            className="mt-4 h-1 bg-app-elevated"
          />
        </div>

        {/* Body */}
        {needsSubscriptionSlug ? (
          <div className="space-y-4 px-6 py-6">
            <h3 className="text-base font-semibold text-app-text">
              {t('addRestaurant.subscriptionNeededTitle')}
            </h3>
            <p className="text-sm text-app-text-secondary">
              {t('addRestaurant.subscriptionNeededDesc')}
            </p>
            <Button onClick={() => onSuccess(needsSubscriptionSlug)} className="w-full">
              {t('addRestaurant.subscriptionNeededCta')}
            </Button>
          </div>
        ) : null}
        <div className={needsSubscriptionSlug ? 'hidden' : 'px-6 py-6'}>
          {/* --- STEP 1: Info ------------------------------ */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="name" className="text-sm font-medium text-app-text">
                  {t('addRestaurant.nameLabel')}
                </Label>
                <Input
                  id="name"
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder={t('addRestaurant.namePlaceholder')}
                  className="h-11 rounded-lg border-app-border focus:border-accent focus:ring-2 focus:ring-accent/20"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="add-restaurant-type" className="text-sm font-medium text-app-text">
                  {t('addRestaurant.typeLabel')}
                </Label>
                <Select value={type} onValueChange={setType}>
                  <SelectTrigger
                    id="add-restaurant-type"
                    className="h-11 rounded-lg border-app-border"
                  >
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

              <div className="space-y-1.5">
                <Label htmlFor="slug" className="text-sm font-medium text-app-text">
                  {t('addRestaurant.slugLabel')}
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="slug"
                    value={slug}
                    onChange={(e) => handleSlugChange(e.target.value)}
                    placeholder={t('addRestaurant.slugPlaceholder')}
                    className="h-11 rounded-lg border-app-border focus:border-accent focus:ring-2 focus:ring-accent/20"
                  />
                  <span className="shrink-0 text-xs text-app-text-muted">.attabl.com</span>
                </div>
              </div>
            </div>
          )}

          {/* --- STEP 2: Summary -------------------------- */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="rounded-xl bg-app-bg p-4">
                <div className="mb-4 flex items-center gap-3">
                  <HugeiconsIcon
                    icon={SparklesIcon}
                    strokeWidth={1.5}
                    size={20}
                    className="text-accent"
                  />
                  <p className="text-sm font-bold text-app-text">{t('addRestaurant.summary')}</p>
                </div>

                <div className="space-y-3">
                  <div className="flex justify-between">
                    <span className="text-xs text-app-text-secondary">
                      {t('addRestaurant.summaryName')}
                    </span>
                    <span className="text-sm font-medium text-app-text">{name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-xs text-app-text-secondary">
                      {t('addRestaurant.summaryType')}
                    </span>
                    <span className="text-sm font-medium text-app-text">
                      {TYPE_KEYS[type] ? t(TYPE_KEYS[type]) : type}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-xs text-app-text-secondary">
                      {t('addRestaurant.summaryAddress')}
                    </span>
                    <span className="text-sm font-medium text-app-text">{slug}.attabl.com</span>
                  </div>
                  <div className="space-y-1 border-t border-app-border pt-3">
                    <p className="text-xs text-app-text-secondary">
                      {t('addRestaurant.summaryBilling')}
                    </p>
                    <p className="text-sm text-app-text">
                      {t('addRestaurant.summaryBillingValue')}
                    </p>
                  </div>
                </div>
              </div>

              {error && (
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className={
            needsSubscriptionSlug
              ? 'hidden'
              : 'flex items-center justify-between border-t border-app-border px-6 py-4'
          }
        >
          <Button
            variant="outline"
            onClick={step === 1 ? onClose : () => setStep(step - 1)}
            className="gap-2 rounded-lg border-app-border text-sm text-app-text-secondary"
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
              className="gap-2 rounded-lg bg-accent text-sm font-semibold text-accent-text hover:bg-accent-hover disabled:opacity-50"
            >
              {t('addRestaurant.next')}
              <HugeiconsIcon icon={ArrowRight02Icon} strokeWidth={1.5} size={16} />
            </Button>
          ) : (
            <Button
              onClick={handleSubmit}
              disabled={loading}
              className="gap-2 rounded-lg bg-accent text-sm font-semibold text-accent-text hover:bg-accent-hover"
            >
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
        </div>
      </DialogContent>
    </Dialog>
  );
}
