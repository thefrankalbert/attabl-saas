'use client';

import Image from 'next/image';
import { HugeiconsIcon } from '@hugeicons/react';
import { PencilEdit02Icon, Restaurant01Icon, Settings02Icon } from '@hugeicons/core-free-icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import type { MenuItem } from '@/types/admin.types';
import type { MenuDetailVM } from './use-menu-detail';
import { isEnterToSubmit } from '@/lib/utils/enter-key';

interface Props {
  vm: MenuDetailVM;
  item: MenuItem;
}

export function MenuItemRow({ vm, item }: Props) {
  const {
    t,
    editingPriceId,
    priceInputRef,
    editingPriceValue,
    setEditingPriceValue,
    saveInlinePrice,
    setEditingPriceId,
    startEditingPrice,
    openEditItemModal,
    setEditingModifiersItem,
    toggleItemAvailable,
    canEdit,
  } = vm;

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-app-elevated">
      {item.image_url ? (
        <Image
          src={item.image_url}
          alt={item.name}
          width={32}
          height={32}
          className="size-8 shrink-0 rounded-md border border-app-border object-cover"
        />
      ) : (
        <div className="flex size-8 shrink-0 items-center justify-center rounded-md border border-app-border bg-app-elevated">
          <HugeiconsIcon
            icon={Restaurant01Icon}
            size={14}
            strokeWidth={1.5}
            className="text-app-text-muted"
          />
        </div>
      )}
      <span className="min-w-32 flex-1 break-words text-sm font-medium text-app-text">
        {item.name}
      </span>

      {/* Inline price editing */}
      {editingPriceId === item.id ? (
        <Input
          ref={priceInputRef}
          type="number"
          className="h-8 w-28 text-right text-base font-bold tabular-nums text-app-text md:text-sm"
          value={editingPriceValue}
          onChange={(e) => setEditingPriceValue(e.target.value)}
          onBlur={() => saveInlinePrice(item)}
          onKeyDown={(e) => {
            if (isEnterToSubmit(e)) saveInlinePrice(item);
            if (e.key === 'Escape') setEditingPriceId(null);
          }}
          min={0}
        />
      ) : (
        <Button
          variant="ghost"
          onClick={() => startEditingPrice(item)}
          disabled={!canEdit}
          className="h-auto px-1 py-0 text-sm font-bold tabular-nums text-app-text hover:text-accent hover:underline"
          title={t('editItem')}
        >
          {t('priceFcfa', { count: item.price })}
        </Button>
      )}

      {(item.modifiers?.length ?? 0) > 0 && (
        <Badge variant="default" className="px-1.5 py-0 text-[10px] font-bold">
          {item.modifiers!.length} mod.
        </Badge>
      )}

      {/* Action buttons */}
      {canEdit && (
        <>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('editItem')}
            onClick={() => openEditItemModal(item)}
            title={t('editItem')}
          >
            <HugeiconsIcon icon={PencilEdit02Icon} size={16} strokeWidth={1.5} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('manageModifiers')}
            onClick={(e) => {
              e.stopPropagation();
              setEditingModifiersItem(item);
            }}
            title={t('manageModifiers')}
          >
            <HugeiconsIcon icon={Settings02Icon} size={16} strokeWidth={1.5} />
          </Button>
        </>
      )}
      <div className="flex items-center gap-2">
        <Label
          htmlFor={`item-available-${item.id}`}
          className={cn(
            'text-xs font-medium',
            item.is_available ? 'text-status-success' : 'text-app-text-muted',
          )}
        >
          {item.is_available ? t('stockLabel') : t('exhaustedLabel')}
        </Label>
        <Switch
          id={`item-available-${item.id}`}
          checked={item.is_available}
          onCheckedChange={() => toggleItemAvailable(item)}
          disabled={!canEdit}
          aria-label={t('itemAvailableSwitch', { name: item.name })}
        />
      </div>
    </div>
  );
}
