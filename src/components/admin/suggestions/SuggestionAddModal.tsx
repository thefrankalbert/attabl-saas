'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Row } from '@/components/shared/FieldRow';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useTranslations } from 'next-intl';
import AdminModal from '@/components/admin/AdminModal';
import type { SuggestionType } from '@/types/inventory.types';
import type { MenuItem, SuggestionTypeConfig } from './types';

interface SuggestionAddModalProps {
  isOpen: boolean;
  onClose: () => void;
  menuItems: MenuItem[];
  suggestionTypes: SuggestionTypeConfig[];
  sourceItemId: string;
  onSourceChange: (value: string) => void;
  targetItemId: string;
  onTargetChange: (value: string) => void;
  suggestionType: SuggestionType;
  onTypeChange: (value: SuggestionType) => void;
  description: string;
  onDescriptionChange: (value: string) => void;
  onSubmit: () => void;
  /** Envoi en cours: le bouton est desactive pour qu'un double clic ne cree pas deux lignes. */
  submitting?: boolean;
}

export default function SuggestionAddModal({
  isOpen,
  onClose,
  menuItems,
  suggestionTypes,
  sourceItemId,
  onSourceChange,
  targetItemId,
  onTargetChange,
  suggestionType,
  onTypeChange,
  description,
  onDescriptionChange,
  onSubmit,
  submitting = false,
}: SuggestionAddModalProps) {
  const t = useTranslations('inventory');
  const tc = useTranslations('common');

  return (
    <AdminModal isOpen={isOpen} onClose={onClose} title={t('newSuggestion')}>
      <FieldGroup>
        <Row label={t('sourceDish')} htmlFor="suggestion-source-dish">
          <Select value={sourceItemId || undefined} onValueChange={onSourceChange}>
            <SelectTrigger id="suggestion-source-dish" className="w-full">
              <SelectValue placeholder={tc('selectPlaceholder')} />
            </SelectTrigger>
            <SelectContent>
              {menuItems.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
        <Field>
          <FieldLabel>{t('suggestionType')}</FieldLabel>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {suggestionTypes.map((st) => (
              <Button
                key={st.value}
                type="button"
                variant={suggestionType === st.value ? 'default' : 'outline'}
                aria-pressed={suggestionType === st.value}
                onClick={() => onTypeChange(st.value)}
              >
                <HugeiconsIcon icon={st.icon} size={16} strokeWidth={1.5} aria-hidden />
                <span>{st.label}</span>
              </Button>
            ))}
          </div>
        </Field>
        <Row label={t('suggestedDish')} htmlFor="suggestion-target-dish">
          <Select value={targetItemId || undefined} onValueChange={onTargetChange}>
            <SelectTrigger id="suggestion-target-dish" className="w-full">
              <SelectValue placeholder={tc('selectPlaceholder')} />
            </SelectTrigger>
            <SelectContent>
              {menuItems.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
        <Row label={t('serverAdvice')} hint={t('addServerAdvice')} htmlFor="suggestion-advice">
          <Input
            id="suggestion-advice"
            value={description}
            onChange={(e) => onDescriptionChange(e.target.value)}
            placeholder={t('serverAdvicePlaceholder')}
          />
        </Row>
      </FieldGroup>

      <DialogFooter className="mt-6 gap-2 sm:gap-0">
        <Button variant="ghost" onClick={onClose}>
          {tc('cancel')}
        </Button>
        <Button onClick={onSubmit} variant="default" disabled={submitting}>
          {tc('add')}
        </Button>
      </DialogFooter>
    </AdminModal>
  );
}
