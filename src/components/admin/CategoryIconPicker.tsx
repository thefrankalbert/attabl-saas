'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Search01Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
// ponytail: exception Lucide assumee. Les noms d'icones sont stockes en base et la vitrine
// (components/tenant/client/CategoryIcon.tsx) les rend avec Lucide: l'admin doit montrer la
// meme icone que le client. Migrer vers Hugeicons demande une table de correspondance ET
// la migration de la vitrine (hors lot Carte).
import { FOOD_ICONS } from '@/lib/config/food-icons';

interface CategoryIconPickerProps {
  value: string | null;
  usedIcons: string[];
  onChange: (iconName: string) => void;
}

export function CategoryIconPicker({ value, usedIcons, onChange }: CategoryIconPickerProps) {
  const t = useTranslations('categories');
  const [search, setSearch] = useState('');

  const filtered = search.trim()
    ? FOOD_ICONS.filter((icon) => {
        const q = search
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        return (
          icon.name.toLowerCase().includes(q) ||
          icon.keywords.some((kw) =>
            kw
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .includes(q),
          )
        );
      })
    : FOOD_ICONS;

  return (
    <div className="space-y-3">
      <div className="relative">
        <HugeiconsIcon
          size={14}
          icon={Search01Icon}
          strokeWidth={1.5}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-app-text-muted"
        />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('iconSearchPlaceholder')}
          className="pl-9 h-8 text-base md:text-sm"
        />
      </div>
      <div className="grid grid-cols-6 gap-1.5 max-h-48 overflow-y-auto scrollbar-hide">
        {filtered.map((icon) => {
          const isSelected = value === icon.name;
          const isUsed = usedIcons.includes(icon.name) && !isSelected;

          return (
            <Button
              key={icon.name}
              type="button"
              title={icon.name}
              onClick={() => onChange(icon.name)}
              variant="outline"
              className={cn(
                'flex items-center justify-center rounded-lg p-2 min-h-[44px] w-full transition-colors border',
                isSelected
                  ? 'border-accent bg-accent/10 text-accent hover:bg-accent/10 hover:text-accent'
                  : isUsed
                    ? 'border-app-border bg-app-bg text-app-text-muted/40 cursor-not-allowed'
                    : 'border-app-border bg-app-bg text-app-text-muted hover:border-app-text-secondary hover:text-app-text',
              )}
              disabled={isUsed}
              aria-pressed={isSelected}
            >
              <HugeiconsIcon icon={icon.component} strokeWidth={1.5} className="w-4 h-4" />
            </Button>
          );
        })}
        {filtered.length === 0 && (
          <p className="col-span-6 text-center text-xs text-app-text-muted py-4">{t('noIcon')}</p>
        )}
      </div>
    </div>
  );
}
