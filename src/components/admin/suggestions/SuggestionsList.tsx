'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import {
  CheckmarkSquare02Icon,
  Delete02Icon,
  Idea01Icon,
  SquareIcon,
} from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { cn } from '@/lib/utils';
import { useTranslations } from 'next-intl';
import type { Suggestion, SuggestionTypeConfig } from './types';

interface SuggestionsListProps {
  items: Suggestion[];
  suggestionTypes: SuggestionTypeConfig[];
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onDelete: (id: string) => void;
}

export default function SuggestionsList({
  items,
  suggestionTypes,
  selectedIds,
  onToggleSelect,
  onDelete,
}: SuggestionsListProps) {
  const t = useTranslations('inventory');
  const tc = useTranslations('common');

  return (
    <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide mt-2 sm:mt-4">
      {items.length > 0 ? (
        <Card className="overflow-hidden">
          {items.map((suggestion) => {
            const typeConfig = suggestionTypes.find(
              (st) => st.value === suggestion.suggestion_type,
            );
            return (
              <div
                key={suggestion.id}
                className={cn(
                  'flex items-center gap-4 px-4 py-3 border-b border-app-border hover:bg-app-bg/50 transition-colors group',
                  selectedIds.has(suggestion.id) && 'bg-accent/5',
                )}
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={tc('aria.select')}
                  onClick={() => onToggleSelect(suggestion.id)}
                  className="text-app-text-muted hover:text-app-text-secondary transition-colors shrink-0 h-auto w-auto p-1"
                >
                  {selectedIds.has(suggestion.id) ? (
                    <HugeiconsIcon
                      size={16}
                      icon={CheckmarkSquare02Icon}
                      strokeWidth={1.5}
                      className="text-accent"
                    />
                  ) : (
                    <HugeiconsIcon size={16} icon={SquareIcon} strokeWidth={1.5} />
                  )}
                </Button>
                {/* Telephone: la pastille passe au-dessus du texte, qui garde la largeur. */}
                <div className="flex flex-1 min-w-0 flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-4">
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 px-2 py-0.5 rounded-[0.625rem] text-[10px] font-medium shrink-0 whitespace-nowrap',
                      typeConfig?.color || 'border border-app-border text-app-text-secondary',
                    )}
                  >
                    {typeConfig && (
                      <HugeiconsIcon
                        icon={typeConfig.icon}
                        size={14}
                        strokeWidth={1.5}
                        aria-hidden
                      />
                    )}
                    {typeConfig?.label}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-app-text break-words">
                      <span className="font-medium">
                        {suggestion.menu_item?.name || tc('unknown')}
                      </span>
                      <span className="text-app-text-muted mx-2">→</span>
                      <span className="font-medium text-accent">
                        {suggestion.suggested_item?.name || tc('unknown')}
                      </span>
                    </p>
                    {suggestion.description && (
                      <p className="text-xs text-app-text-muted break-words mt-0.5 italic">
                        {suggestion.description}
                      </p>
                    )}
                  </div>
                </div>
                <div className="lg:opacity-0 lg:group-hover:opacity-100 transition-opacity shrink-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="size-8 p-0 text-status-error hover:bg-status-error-bg hover:text-status-error"
                    aria-label={tc('delete')}
                    title={tc('delete')}
                    onClick={() => onDelete(suggestion.id)}
                  >
                    <HugeiconsIcon size={14} icon={Delete02Icon} strokeWidth={1.5} />
                  </Button>
                </div>
              </div>
            );
          })}
        </Card>
      ) : (
        <AdminEmptyState
          icon={Idea01Icon}
          title={t('noSuggestions')}
          description={t('addServerAdvice')}
        />
      )}
    </div>
  );
}
