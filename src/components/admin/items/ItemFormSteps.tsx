'use client';

import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Alert02Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Row } from '@/components/shared/FieldRow';
import { ItemPhotoFields } from './ItemPhotoFields';
import { ALLERGENS } from '@/lib/config/allergens';
import type { Category, CurrencyCode } from '@/types/admin.types';
import type { ItemFormSetters, ItemFormState } from './ItemFormModal';

interface StepProps {
  state: ItemFormState;
  setters: ItemFormSetters;
}

/** Step 1 - names, descriptions, category. */
export function ItemBasicStep({
  state,
  setters,
  categories,
}: StepProps & { categories: Category[] }) {
  const t = useTranslations('items');
  return (
    <FieldGroup>
      <Row label={t('nameFr')} htmlFor="item-form-name">
        <Input
          id="item-form-name"
          value={state.name}
          onChange={(e) => setters.setName(e.target.value)}
          placeholder={t('nameFrPlaceholder')}
        />
      </Row>
      <Row label={t('nameEn')} htmlFor="item-form-name-en">
        <Input
          id="item-form-name-en"
          value={state.nameEn}
          onChange={(e) => setters.setNameEn(e.target.value)}
          placeholder={t('nameEnPlaceholder')}
        />
      </Row>
      <Field>
        <FieldLabel htmlFor="item-form-desc">{t('descriptionFr')}</FieldLabel>
        <Textarea
          id="item-form-desc"
          value={state.description}
          onChange={(e) => setters.setDescription(e.target.value)}
          placeholder={t('descriptionFrPlaceholder')}
          rows={3}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="item-form-desc-en">{t('descriptionEn')}</FieldLabel>
        <Textarea
          id="item-form-desc-en"
          value={state.descriptionEn}
          onChange={(e) => setters.setDescriptionEn(e.target.value)}
          placeholder={t('descriptionEnPlaceholder')}
          rows={3}
        />
      </Field>
      <Row label={t('category')} htmlFor="item-form-category">
        <Select value={state.categoryId} onValueChange={setters.setCategoryId}>
          <SelectTrigger id="item-form-category" className="w-full">
            <SelectValue placeholder={t('selectCategory')} />
          </SelectTrigger>
          <SelectContent>
            {categories.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>
    </FieldGroup>
  );
}

/** Step 2 - prices and availability. */
export function ItemPricingStep({
  state,
  setters,
  secondaryCurrencies,
}: StepProps & { secondaryCurrencies: CurrencyCode[] }) {
  const t = useTranslations('items');
  return (
    <FieldGroup>
      <Row label={t('price')} htmlFor="item-form-price">
        <Input
          id="item-form-price"
          type="number"
          value={state.price}
          onChange={(e) => setters.setPrice(e.target.value === '' ? '' : Number(e.target.value))}
          min={0}
          className="w-32"
        />
      </Row>
      {secondaryCurrencies.length > 0 && (
        <FieldSet>
          <FieldDescription>{t('optionalPriceHint')}</FieldDescription>
          <FieldGroup>
            {secondaryCurrencies.map((cur) => (
              <Row
                key={cur}
                label={t('priceInCurrency', { currency: cur })}
                htmlFor={`item-form-price-${cur}`}
              >
                <Input
                  id={`item-form-price-${cur}`}
                  type="number"
                  value={state.prices[cur] ?? ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    setters.setPrices((prev) => {
                      if (val === '' || Number(val) === 0) {
                        const next = { ...prev };
                        delete next[cur];
                        return next;
                      }
                      return { ...prev, [cur]: Number(val) };
                    });
                  }}
                  min={0}
                  step={cur === 'XAF' ? 1 : 0.01}
                  placeholder="0"
                  className="w-32 text-base md:text-sm"
                />
              </Row>
            ))}
          </FieldGroup>
        </FieldSet>
      )}
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor="item-form-available">{t('available')}</FieldLabel>
        </FieldContent>
        <Switch
          id="item-form-available"
          checked={state.isAvailable}
          onCheckedChange={setters.setIsAvailable}
        />
      </Field>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor="item-form-featured">{t('featured')}</FieldLabel>
        </FieldContent>
        <Switch
          id="item-form-featured"
          checked={state.isFeatured}
          onCheckedChange={setters.setIsFeatured}
        />
      </Field>
    </FieldGroup>
  );
}

/** Step 3 - photos, allergens, calories. */
export function ItemDetailsStep({ state, setters }: StepProps) {
  const ta = useTranslations('allergens');
  const { allergens } = state;
  return (
    <FieldGroup>
      <ItemPhotoFields
        imageUrl={state.imageUrl}
        setImageUrl={setters.setImageUrl}
        galleryImages={state.galleryImages}
        setGalleryImages={setters.setGalleryImages}
      />
      <FieldSet>
        <FieldLegend variant="label" className="flex items-center gap-1">
          <HugeiconsIcon
            size={16}
            icon={Alert02Icon}
            strokeWidth={1.5}
            className="text-status-warning"
          />
          {ta('title')}
        </FieldLegend>
        <div className="flex flex-wrap gap-2">
          {ALLERGENS.map((a) => {
            const selected = allergens.includes(a);
            return (
              <Button
                key={a}
                type="button"
                size="sm"
                variant={selected ? 'default' : 'outline'}
                aria-pressed={selected}
                onClick={() =>
                  setters.setAllergens((prev) =>
                    selected ? prev.filter((x) => x !== a) : [...prev, a],
                  )
                }
              >
                {ta(a)}
              </Button>
            );
          })}
        </div>
      </FieldSet>
      <Row label={ta('calories')} htmlFor="item-form-calories">
        <Input
          id="item-form-calories"
          type="number"
          value={state.calories}
          onChange={(e) => setters.setCalories(e.target.value === '' ? '' : Number(e.target.value))}
          min={0}
          placeholder={ta('caloriesPlaceholder')}
          className="w-32"
        />
      </Row>
    </FieldGroup>
  );
}
