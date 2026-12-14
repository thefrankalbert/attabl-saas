'use client';

import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon, Tick02Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import AdminModal from '@/components/admin/AdminModal';
import { ItemBasicStep, ItemDetailsStep, ItemPricingStep } from './ItemFormSteps';
import { useToast } from '@/components/ui/use-toast';
import type { Category, CurrencyCode, MenuItem } from '@/types/admin.types';

export type FormStep = 1 | 2 | 3;

export interface ItemFormState {
  name: string;
  nameEn: string;
  description: string;
  descriptionEn: string;
  price: number | string;
  categoryId: string;
  imageUrl: string;
  galleryImages: string[];
  isAvailable: boolean;
  isFeatured: boolean;
  allergens: string[];
  calories: number | '';
  prices: Record<string, number>;
  formStep: FormStep;
}

export interface ItemFormSetters {
  setName: (v: string) => void;
  setNameEn: (v: string) => void;
  setDescription: (v: string) => void;
  setDescriptionEn: (v: string) => void;
  setPrice: (v: number | string) => void;
  setCategoryId: (v: string) => void;
  setImageUrl: (v: string) => void;
  setGalleryImages: (updater: string[] | ((prev: string[]) => string[])) => void;
  setIsAvailable: (v: boolean) => void;
  setIsFeatured: (v: boolean) => void;
  setAllergens: (updater: (prev: string[]) => string[]) => void;
  setCalories: (v: number | '') => void;
  setPrices: (updater: (prev: Record<string, number>) => Record<string, number>) => void;
  setFormStep: (updater: (prev: FormStep) => FormStep) => void;
}

interface ItemFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingItem: MenuItem | null;
  categories: Category[];
  secondaryCurrencies: CurrencyCode[];
  saving: boolean;
  onSubmit: () => void;
  state: ItemFormState;
  setters: ItemFormSetters;
}

export function ItemFormModal({
  isOpen,
  onClose,
  editingItem,
  categories,
  secondaryCurrencies,
  saving,
  onSubmit,
  state,
  setters,
}: ItemFormModalProps) {
  const t = useTranslations('items');
  const { toast } = useToast();
  const { name, price, categoryId, formStep } = state;
  const stepLabels = [t('stepBasicInfo'), t('stepPricing'), t('stepPhotoDetails')];

  return (
    <AdminModal
      isOpen={isOpen}
      onClose={onClose}
      title={editingItem ? t('editItemTitle') : t('newItemTitle')}
    >
      <div>
        {/* Step indicator */}
        <div className="mb-6 flex items-center gap-2">
          {([1, 2, 3] as const).map((step) => (
            <Button
              key={step}
              type="button"
              size="sm"
              variant={formStep === step ? 'secondary' : 'ghost'}
              aria-current={formStep === step ? 'step' : undefined}
              onClick={() => {
                if (step < formStep) setters.setFormStep(() => step);
              }}
            >
              {formStep > step ? (
                <HugeiconsIcon size={16} icon={Tick02Icon} strokeWidth={1.5} />
              ) : (
                <span className="tabular-nums">{step}.</span>
              )}
              <span className="hidden sm:inline">{stepLabels[step - 1]}</span>
            </Button>
          ))}
        </div>

        {formStep === 1 && (
          <ItemBasicStep state={state} setters={setters} categories={categories} />
        )}
        {formStep === 2 && (
          <ItemPricingStep
            state={state}
            setters={setters}
            secondaryCurrencies={secondaryCurrencies}
          />
        )}
        {formStep === 3 && <ItemDetailsStep state={state} setters={setters} />}

        {/* Navigation buttons */}
        <DialogFooter className="mt-6 gap-2 sm:gap-0">
          {formStep > 1 && (
            <Button
              type="button"
              variant="ghost"
              className="sm:mr-auto"
              onClick={() => setters.setFormStep((s) => (s - 1) as FormStep)}
            >
              {t('previous')}
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('cancel')}
          </Button>
          {formStep < 3 ? (
            <Button
              type="button"
              variant="default"
              onClick={() => {
                if (formStep === 1) {
                  if (!name.trim()) {
                    toast({ title: t('validationNameRequired'), variant: 'destructive' });
                    return;
                  }
                  if (!categoryId) {
                    toast({ title: t('validationCategoryRequired'), variant: 'destructive' });
                    return;
                  }
                }
                if (formStep === 2) {
                  if (!price || Number(price) <= 0) {
                    toast({ title: t('validationPriceRequired'), variant: 'destructive' });
                    return;
                  }
                }
                setters.setFormStep((s) => (s + 1) as FormStep);
              }}
            >
              {t('next')}
            </Button>
          ) : (
            <Button type="button" disabled={saving} variant="default" onClick={onSubmit}>
              {saving && (
                <HugeiconsIcon
                  size={16}
                  icon={Loading03Icon}
                  strokeWidth={1.5}
                  className="animate-spin"
                />
              )}
              {editingItem ? t('update') : t('create')}
            </Button>
          )}
        </DialogFooter>
      </div>
    </AdminModal>
  );
}
