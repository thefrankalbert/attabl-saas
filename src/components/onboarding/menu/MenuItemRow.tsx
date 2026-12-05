'use client';

import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import {
  Camera01Icon,
  Cancel01Icon,
  Delete02Icon,
  Loading03Icon,
} from '@hugeicons/core-free-icons';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from '@/components/ui/input-group';
import { getCurrencySymbol } from '@/lib/utils/currency';
import { Ico } from '../onboarding-ui';
import type { CategoryItem } from './menu-data';

interface MenuItemRowProps {
  categoryId: string;
  item: CategoryItem;
  currency?: string;
  uploadingItemId: string | null;
  updateArticle: (
    categoryId: string,
    itemId: string,
    field: 'name' | 'price' | 'imageUrl',
    value: string,
  ) => void;
  deleteArticle: (categoryId: string, itemId: string) => void;
  handleItemPhotoUpload: (categoryId: string, itemId: string, file: File) => void;
}

export function MenuItemRow({
  categoryId,
  item,
  currency,
  uploadingItemId,
  updateArticle,
  deleteArticle,
  handleItemPhotoUpload,
}: MenuItemRowProps) {
  const t = useTranslations('onboarding');
  const tc = useTranslations('common');

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-app-border px-3 py-2 last:border-b-0 sm:flex-nowrap">
      {/* Photo upload */}
      <div className="relative shrink-0">
        {/* eslint-disable-next-line react/forbid-elements -- <input type="file"> is the CLAUDE.md-documented exception (no shadcn equivalent) */}
        <input
          type="file"
          accept="image/*"
          className="hidden"
          id={`photo-${item.id}`}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            handleItemPhotoUpload(categoryId, item.id, file);
            if (e.target) e.target.value = '';
          }}
        />
        {uploadingItemId === item.id ? (
          <div className="flex size-11 items-center justify-center rounded-lg border border-app-border">
            <Ico icon={Loading03Icon} className="animate-spin text-app-text-secondary" />
          </div>
        ) : item.imageUrl ? (
          <div className="relative size-11">
            <Image
              src={item.imageUrl}
              alt=""
              width={44}
              height={44}
              // Apercu local (blob:, data:) ou hote de developpement http: pas d'optimiseur.
              unoptimized={!item.imageUrl.startsWith('https://')}
              className="size-11 rounded-lg object-cover"
            />
            <Button
              type="button"
              variant="destructive"
              size="icon"
              aria-label={tc('aria.removeImage')}
              onClick={() => updateArticle(categoryId, item.id, 'imageUrl', '')}
              className="absolute -right-1 -top-1 h-5 w-5 min-h-0 min-w-0 rounded-full p-0 after:absolute after:-inset-3 after:content-['']"
            >
              <Ico icon={Cancel01Icon} size={12} className="text-white" />
            </Button>
          </div>
        ) : (
          <Label
            htmlFor={`photo-${item.id}`}
            title={t('articlePhoto')}
            className="flex size-11 cursor-pointer items-center justify-center rounded-lg border border-dashed border-app-border transition-colors hover:bg-app-hover"
          >
            <Ico icon={Camera01Icon} className="text-app-text-secondary" />
          </Label>
        )}
      </div>
      <Input
        placeholder={t('articleNamePlaceholder')}
        aria-label={t('articleNamePlaceholder')}
        maxLength={200}
        value={item.name}
        onChange={(e) => updateArticle(categoryId, item.id, 'name', e.target.value)}
        className="h-9 min-w-0 flex-[1_1_calc(100%-3.25rem)] border-transparent sm:flex-1 bg-transparent shadow-none focus-visible:border-app-border"
      />
      <InputGroup className="ms-[3.25rem] min-w-0 flex-1 sm:ms-0 sm:w-36 sm:flex-none sm:shrink-0">
        <InputGroupInput
          type="number"
          min="0"
          step="0.01"
          inputMode="decimal"
          className="max-sm:[appearance:textfield] max-sm:[&::-webkit-inner-spin-button]:appearance-none max-sm:[&::-webkit-outer-spin-button]:appearance-none"
          placeholder={t('articlePrice')}
          aria-label={t('articlePrice')}
          value={item.price}
          onChange={(e) => updateArticle(categoryId, item.id, 'price', e.target.value)}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupText>{getCurrencySymbol(currency || 'EUR')}</InputGroupText>
        </InputGroupAddon>
      </InputGroup>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => deleteArticle(categoryId, item.id)}
        className="min-h-11 min-w-11 shrink-0 text-app-text-secondary hover:bg-status-error-bg hover:text-status-error"
        aria-label={t('deleteArticle')}
      >
        <Ico icon={Delete02Icon} />
      </Button>
    </div>
  );
}
