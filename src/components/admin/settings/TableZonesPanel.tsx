'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import {
  Cancel01Icon,
  Delete02Icon,
  Location01Icon,
  PencilEdit01Icon,
  PlusSignIcon,
  Tick02Icon,
} from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { Zone } from './tables.types';
import { isEnterToSubmit } from '@/lib/utils/enter-key';

interface TableZonesPanelProps {
  zones: Zone[];
  selectedZoneId: string | null;
  editingZoneId: string | null;
  editingZoneName: string;
  onSelectZone: (zoneId: string) => void;
  onEditingZoneNameChange: (value: string) => void;
  onSaveZoneName: (zoneId: string) => void;
  onCancelEditZone: () => void;
  onStartEditZone: (zone: Zone) => void;
  onDeleteZone: (zone: Zone) => void;
  onAddZone: () => void;
}

export function TableZonesPanel({
  zones,
  selectedZoneId,
  editingZoneId,
  editingZoneName,
  onSelectZone,
  onEditingZoneNameChange,
  onSaveZoneName,
  onCancelEditZone,
  onStartEditZone,
  onDeleteZone,
  onAddZone,
}: TableZonesPanelProps) {
  const t = useTranslations('tables');
  const tc = useTranslations('common');

  return (
    <SectionCard
      icon={Location01Icon}
      title={t('zonesHeader')}
      headingLevel="h2"
      className="w-full shrink-0 lg:w-72"
      action={<Badge variant="muted">{t('zoneCount', { count: zones.length })}</Badge>}
    >
      <div className="space-y-1">
        {zones.map((zone) => {
          const selected = selectedZoneId === zone.id;
          return (
            <div
              key={zone.id}
              className={cn(
                'group flex items-center gap-1 rounded-lg border px-1 transition-colors',
                selected ? 'border-app-border bg-app-elevated' : 'border-transparent',
              )}
            >
              {editingZoneId === zone.id ? (
                <div className="flex min-w-0 flex-1 items-center gap-1 py-1">
                  <Input
                    value={editingZoneName}
                    onChange={(e) => onEditingZoneNameChange(e.target.value)}
                    className="h-8"
                    aria-label={t('zoneNameLabel')}
                    onKeyDown={(e) => {
                      if (isEnterToSubmit(e)) onSaveZoneName(zone.id);
                      if (e.key === 'Escape') onCancelEditZone();
                    }}
                    autoFocus
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={tc('confirm')}
                    onClick={() => onSaveZoneName(zone.id)}
                    className="size-8 shrink-0 text-status-success"
                  >
                    <HugeiconsIcon icon={Tick02Icon} strokeWidth={1.5} size={16} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={tc('cancel')}
                    onClick={onCancelEditZone}
                    className="size-8 shrink-0 text-app-text-muted"
                  >
                    <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} size={16} />
                  </Button>
                </div>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    aria-pressed={selected}
                    onClick={() => onSelectZone(zone.id)}
                    className="h-10 min-w-0 flex-1 justify-start gap-2 px-2 font-normal hover:bg-transparent"
                  >
                    <span
                      className={cn(
                        'min-w-0 flex-1 truncate text-left text-sm',
                        selected ? 'font-semibold text-app-text' : 'text-app-text',
                      )}
                    >
                      {zone.name}
                    </span>
                    <Badge variant="outline" className="font-mono">
                      {zone.prefix}
                    </Badge>
                  </Button>
                  <div className="flex items-center transition-opacity focus-within:opacity-100 lg:pointer-fine:opacity-0 lg:pointer-fine:group-hover:opacity-100">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={tc('edit')}
                      onClick={() => onStartEditZone(zone)}
                      className="size-8 text-app-text-muted"
                    >
                      <HugeiconsIcon icon={PencilEdit01Icon} strokeWidth={1.5} size={16} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={tc('delete')}
                      onClick={() => onDeleteZone(zone)}
                      title={tc('delete')}
                      className="size-8 text-status-error"
                    >
                      <HugeiconsIcon icon={Delete02Icon} strokeWidth={1.5} size={16} />
                    </Button>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

      <Button variant="outline" size="sm" className="mt-3 w-full" onClick={onAddZone}>
        <HugeiconsIcon icon={PlusSignIcon} strokeWidth={1.5} size={16} />
        {t('addZone')}
      </Button>
    </SectionCard>
  );
}
