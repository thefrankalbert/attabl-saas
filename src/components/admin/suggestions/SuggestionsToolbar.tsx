'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import {
  CancelCircleIcon,
  CheckmarkSquare02Icon,
  MagicWand01Icon,
  PlusSignIcon,
  Search01Icon,
  SquareIcon,
} from '@hugeicons/core-free-icons';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useTranslations } from 'next-intl';
import AdminPageHeader from '@/components/admin/AdminPageHeader';

interface SuggestionsToolbarProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  canAutoGenerate: boolean;
  onAutoGenerate: () => void;
  generating: boolean;
  menuItemsCount: number;
  onAdd: () => void;
  hasSuggestions: boolean;
  selectedCount: number;
  filteredCount: number;
  onToggleSelectAll: () => void;
  onBulkDelete: () => void;
}

export default function SuggestionsToolbar({
  searchQuery,
  onSearchChange,
  canAutoGenerate,
  onAutoGenerate,
  generating,
  menuItemsCount,
  onAdd,
  hasSuggestions,
  selectedCount,
  filteredCount,
  onToggleSelectAll,
  onBulkDelete,
}: SuggestionsToolbarProps) {
  const t = useTranslations('inventory');
  const tc = useTranslations('common');

  return (
    <div className="shrink-0 space-y-4">
      <AdminPageHeader
        title={t('suggestions')}
        actions={
          <>
            <div className="relative w-full max-w-xs">
              <HugeiconsIcon
                size={16}
                icon={Search01Icon}
                strokeWidth={1.5}
                className="absolute left-3 top-2.5 text-app-text-muted"
              />
              <Input
                placeholder={t('searchDish')}
                className="pl-9"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
              />
            </div>
            {canAutoGenerate && (
              <Button
                onClick={onAutoGenerate}
                variant="outline"
                size="sm"
                className="h-9"
                disabled={generating || menuItemsCount === 0}
              >
                <HugeiconsIcon size={16} icon={MagicWand01Icon} strokeWidth={1.5} />
                {generating ? tc('loading') : t('autoGenerate')}
              </Button>
            )}
            <Button onClick={onAdd} variant="default" size="sm" className="ml-auto h-9">
              <HugeiconsIcon size={16} icon={PlusSignIcon} strokeWidth={1.5} />
              {t('addSuggestion')}
            </Button>
          </>
        }
      />

      {/* Bulk actions */}
      {hasSuggestions && (
        <div className="flex items-center gap-2 shrink-0">
          <Button variant="outline" size="sm" className="gap-1.5" onClick={onToggleSelectAll}>
            {selectedCount === filteredCount && filteredCount > 0 ? (
              <HugeiconsIcon size={16} icon={CheckmarkSquare02Icon} strokeWidth={1.5} />
            ) : (
              <HugeiconsIcon size={16} icon={SquareIcon} strokeWidth={1.5} />
            )}
            {selectedCount === filteredCount && filteredCount > 0
              ? t('deselectAll')
              : t('selectAll')}
          </Button>
          {selectedCount > 0 && (
            <Button
              variant="destructive"
              size="sm"
              className="gap-1.5"
              title={tc('delete')}
              onClick={onBulkDelete}
            >
              <HugeiconsIcon size={16} icon={CancelCircleIcon} strokeWidth={1.5} />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
