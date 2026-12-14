'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useToast } from '@/components/ui/use-toast';
import { HugeiconsIcon } from '@hugeicons/react';
import { GlobalIcon, Loading03Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DialogFooter } from '@/components/ui/dialog';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Row } from '@/components/shared/FieldRow';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import ImageUpload from '@/components/shared/ImageUpload';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { Menu, Venue } from '@/types/admin.types';
import type { MenuFormData } from '@/hooks/useMenusData';

// --- Types ----------------------------------------------

interface MenuFormProps {
  editingMenu: Menu | null;
  menus: Menu[];
  venues: Venue[];
  parentMenuId?: string | null;
  onSubmit: (data: MenuFormData) => Promise<void>;
  onCancel: () => void;
}

// --- Component ------------------------------------------

export default function MenuForm({
  editingMenu,
  menus,
  venues,
  parentMenuId,
  onSubmit,
  onCancel,
}: MenuFormProps) {
  const t = useTranslations('menus');
  const tc = useTranslations('common');
  const { toast } = useToast();

  // Form state - initialized from editingMenu or defaults
  const [formName, setFormName] = useState(editingMenu?.name ?? '');
  const [formNameEn, setFormNameEn] = useState(editingMenu?.name_en ?? '');
  const [formDescription, setFormDescription] = useState(editingMenu?.description ?? '');
  const [formDescriptionEn, setFormDescriptionEn] = useState(editingMenu?.description_en ?? '');
  const [formImageUrl, setFormImageUrl] = useState(editingMenu?.image_url ?? '');
  const [formVenueId, setFormVenueId] = useState<string | null>(editingMenu?.venue_id ?? null);
  const [formParentMenuId, setFormParentMenuId] = useState<string | null>(
    editingMenu?.parent_menu_id ?? parentMenuId ?? null,
  );
  const [formIsShared, setFormIsShared] = useState<boolean>(
    editingMenu ? !editingMenu.venue_id : false,
  );
  const [formIsActive, setFormIsActive] = useState(editingMenu?.is_active ?? true);
  const [formIsTransversal, setFormIsTransversal] = useState<boolean>(
    editingMenu?.is_transversal_menu ?? false,
  );
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Un nom vide ou fait d'espaces abandonnait sans un mot (audit 2026-11-10, C-060).
    if (!formName.trim()) {
      toast({ title: tc('nameRequired'), variant: 'destructive' });
      return;
    }
    setSaving(true);

    try {
      await onSubmit({
        name: formName,
        name_en: formNameEn,
        description: formDescription,
        description_en: formDescriptionEn,
        image_url: formImageUrl,
        venue_id: formVenueId,
        parent_menu_id: formParentMenuId,
        is_active: formIsActive,
        is_transversal_menu: formIsTransversal,
      });
    } catch {
      // Error already handled by parent via toast
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <FieldGroup>
        <Row label={t('nameFr')} htmlFor="menu-name">
          <Input
            id="menu-name"
            value={formName}
            onChange={(e) => setFormName(e.target.value)}
            placeholder={t('nameFrPlaceholder')}
            required
          />
        </Row>
        <Row label={t('nameEn')} htmlFor="menu-name-en">
          <Input
            id="menu-name-en"
            value={formNameEn}
            onChange={(e) => setFormNameEn(e.target.value)}
            placeholder={t('nameEnPlaceholder')}
          />
        </Row>
        <Row label={t('descriptionFr')} htmlFor="menu-desc">
          <Input
            id="menu-desc"
            value={formDescription}
            onChange={(e) => setFormDescription(e.target.value)}
            placeholder={t('descriptionFrPlaceholder')}
          />
        </Row>
        <Row label={t('descriptionEn')} htmlFor="menu-desc-en">
          <Input
            id="menu-desc-en"
            value={formDescriptionEn}
            onChange={(e) => setFormDescriptionEn(e.target.value)}
            placeholder={t('descriptionEnPlaceholder')}
          />
        </Row>
        <Field>
          <FieldContent>
            <FieldLabel>{t('coverImage')}</FieldLabel>
            <FieldDescription>{t('coverImageDesc')}</FieldDescription>
          </FieldContent>
          <div className="max-w-sm">
            <ImageUpload
              value={formImageUrl}
              onChange={setFormImageUrl}
              onRemove={() => setFormImageUrl('')}
              bucket="menu-items"
              aspect={16 / 9}
              maxWidth={1200}
            />
          </div>
        </Field>

        {venues.length > 0 && (
          <Field orientation="horizontal">
            <Checkbox
              id="menu-shared"
              checked={formIsShared}
              onCheckedChange={(checked) => {
                const next = checked === true;
                setFormIsShared(next);
                if (next) setFormVenueId(null);
              }}
            />
            <FieldContent>
              <FieldLabel htmlFor="menu-shared">
                <HugeiconsIcon size={16} icon={GlobalIcon} strokeWidth={1.5} />
                {t('sharedMenu')}
              </FieldLabel>
              <FieldDescription>{t('sharedMenuHint')}</FieldDescription>
            </FieldContent>
          </Field>
        )}

        <Row label={t('spaceOptional')} htmlFor="menu-venue">
          <Select
            value={formVenueId || '__none__'}
            onValueChange={(val) => setFormVenueId(val === '__none__' ? null : val)}
            disabled={formIsShared}
          >
            <SelectTrigger id="menu-venue" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">{t('noSpaceIndependent')}</SelectItem>
              {venues.map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  {v.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
        <Row label={t('parentMenu')} htmlFor="menu-parent">
          <Select
            value={formParentMenuId || '__none__'}
            onValueChange={(val) => setFormParentMenuId(val === '__none__' ? null : val)}
          >
            <SelectTrigger id="menu-parent" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">{t('noParentMain')}</SelectItem>
              {menus
                .filter((m) => m.id !== editingMenu?.id)
                .map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </Row>

        <Field orientation="horizontal">
          <Checkbox
            id="menu-active"
            checked={formIsActive}
            onCheckedChange={(checked) => setFormIsActive(checked === true)}
          />
          <FieldLabel htmlFor="menu-active">{t('activeVisibleToClients')}</FieldLabel>
        </Field>

        <Field orientation="horizontal">
          <FieldContent>
            <FieldLabel htmlFor="menu-transversal">{t('transversalMenu')}</FieldLabel>
            <FieldDescription>{t('transversalMenuHint')}</FieldDescription>
          </FieldContent>
          <Switch
            id="menu-transversal"
            checked={formIsTransversal}
            onCheckedChange={setFormIsTransversal}
          />
        </Field>
      </FieldGroup>

      <DialogFooter className="gap-2 sm:gap-0">
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t('cancel')}
        </Button>
        <Button type="submit" disabled={saving} variant="default">
          {saving && (
            <HugeiconsIcon
              size={16}
              icon={Loading03Icon}
              strokeWidth={1.5}
              className="animate-spin"
            />
          )}
          {editingMenu ? t('update') : t('create')}
        </Button>
      </DialogFooter>
    </form>
  );
}
