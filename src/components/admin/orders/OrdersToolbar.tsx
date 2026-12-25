'use client';

import { useState, useRef, useCallback } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Input } from '@/components/ui/input';
import { Kbd } from '@/components/ui/kbd';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowDown01Icon,
  ReceiptTextIcon,
  Search01Icon,
  VolumeHighIcon,
  VolumeOffIcon,
} from '@hugeicons/core-free-icons';
import { useSound } from '@/contexts/SoundContext';
import { useSegmentTerms } from '@/hooks/useSegmentTerms';
import { cn } from '@/lib/utils';
import { usePermissions } from '@/hooks/usePermissions';
import { canOpenAdminSubPath } from '@/lib/auth/admin-route-permissions';
import {
  ACTIVE_STATUSES,
  ORDER_FILTER_STATUSES,
  isActiveSelection,
  type OrderFilterStatus,
} from '@/lib/orders/status-filter';
import SoundPicker from './SoundPicker';

interface OrdersToolbarProps {
  search: string;
  setSearch: Dispatch<SetStateAction<string>>;
  /** Statuts coches (vide = toutes les commandes). */
  statuses: OrderFilterStatus[];
  onStatusesChange: (next: OrderFilterStatus[]) => void;
}

/** Search input + status chips (combinables) + sound settings button (with long-press picker). */
export default function OrdersToolbar({
  search,
  setSearch,
  statuses,
  onStatusesChange,
}: OrdersToolbarProps) {
  const t = useTranslations('orders');
  const tc = useTranslations('common');
  const th = useTranslations('houseAccount');
  const seg = useSegmentTerms();
  const { soundEnabled, toggleSound } = useSound();
  const params = useParams<{ site: string }>();
  const houseAccountsHref = `/sites/${params?.site ?? ''}/admin/orders/house-accounts`;
  // Les ardoises sont de l'argent: lien cache a qui n'encaisse pas.
  const { levels: permissions } = usePermissions();
  const showHouseAccounts = canOpenAdminSubPath('/orders/house-accounts', permissions);

  const STATUS_LABEL: Record<OrderFilterStatus, string> = {
    pending: t('tabPending'),
    preparing: seg.inProduction,
    ready: t('tabReady'),
    delivered: t('tabCompleted'),
  };

  const [showSoundPicker, setShowSoundPicker] = useState(false);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggered = useRef(false);

  const handleSoundPointerDown = useCallback(() => {
    longPressTriggered.current = false;
    longPressTimer.current = setTimeout(() => {
      longPressTriggered.current = true;
      setShowSoundPicker(true);
    }, 500);
  }, []);

  const handleSoundPointerUp = useCallback(() => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    if (!longPressTriggered.current) {
      toggleSound();
    }
  }, [toggleSound]);

  const handleSoundPointerLeave = useCallback(() => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  }, []);

  return (
    <div className="shrink-0">
      {/* Une seule rangee d'outils: recherche, puces de statut combinables,
          "Toutes" et "En cours" (raccourci des trois premiers). Les puces defilent
          seules (jamais la rangee), pour que Ardoises et le son restent visibles. */}
      <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 sm:gap-3">
        <div className="relative w-full md:w-auto md:min-w-48 md:max-w-xs shrink-0">
          <HugeiconsIcon
            icon={Search01Icon}
            size={16}
            strokeWidth={1.5}
            className="absolute left-2.5 top-2.5 text-app-text-muted"
          />
          <Input
            data-search-input
            placeholder={t('searchTable')}
            className="h-9 pl-9 md:pr-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {/* Le raccourci F existe deja (focus sur la recherche, OrdersClient). */}
          <Kbd className="absolute right-2 top-2.5 hidden md:inline-flex">F</Kbd>
        </div>

        <div className="flex w-full min-w-0 items-center gap-2 max-md:mb-2 md:order-last xl:order-none xl:w-auto xl:flex-1">
          <Button
            variant="outline"
            size="sm"
            aria-pressed={statuses.length === 0}
            onClick={() => onStatusesChange([])}
            className={cn(
              'shrink-0 border-app-border text-[13px]',
              statuses.length === 0 && 'bg-app-elevated text-app-text',
            )}
          >
            {t('tabAll')}
          </Button>
          {/* Telephone: les quatre statuts ne tiennent pas, menu a choix multiple. */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                aria-label={t('filterByStatus')}
                className="min-w-0 border-app-border text-[13px] md:hidden"
              >
                <span className="truncate">{t('statusLabel')}</span>
                {statuses.length > 0 && <Badge variant="muted">{statuses.length}</Badge>}
                <HugeiconsIcon icon={ArrowDown01Icon} size={14} strokeWidth={1.5} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {ORDER_FILTER_STATUSES.map((value) => (
                <DropdownMenuCheckboxItem
                  key={value}
                  checked={statuses.includes(value)}
                  onSelect={(e) => e.preventDefault()}
                  onCheckedChange={(checked) =>
                    onStatusesChange(
                      ORDER_FILTER_STATUSES.filter((s) =>
                        s === value ? checked === true : statuses.includes(s),
                      ),
                    )
                  }
                >
                  {STATUS_LABEL[value]}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {/* ScrollArea shadcn (barre visible): a 768 px barre depliee, Terminees etait
              coupe net contre En cours. */}
          {/* -mb-3 rend la place reservee a la barre de defilement, sinon les puces
              remontent de 6 px par rapport a "Toutes" et "En cours". Sous md, max-md:mb-2
              empeche la rangee suivante (Ardoises, son) de recouvrir cette barre. */}
          <ScrollArea type="auto" className="-mb-3 hidden min-w-0 pb-3 md:block">
            <ToggleGroup
              type="multiple"
              variant="outline"
              size="sm"
              value={statuses}
              onValueChange={(next) =>
                onStatusesChange(ORDER_FILTER_STATUSES.filter((s) => next.includes(s)))
              }
              aria-label={t('filterByStatus')}
              className="w-max"
            >
              {ORDER_FILTER_STATUSES.map((value) => (
                <ToggleGroupItem
                  key={value}
                  value={value}
                  className="h-9 flex-none border-app-border px-3 text-[13px] hover:bg-app-hover hover:text-app-text data-[state=on]:bg-app-elevated data-[state=on]:text-app-text"
                >
                  {STATUS_LABEL[value]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <ScrollBar orientation="horizontal" />
          </ScrollArea>
          <Button
            variant="outline"
            size="sm"
            aria-pressed={isActiveSelection(statuses)}
            onClick={() =>
              onStatusesChange(isActiveSelection(statuses) ? [] : [...ACTIVE_STATUSES])
            }
            className={cn(
              'shrink-0 border-app-border text-[13px]',
              isActiveSelection(statuses) && 'bg-app-elevated text-app-text',
            )}
          >
            {t('tabInProgress')}
          </Button>
        </div>

        {showHouseAccounts && (
          <Button asChild variant="outline" size="sm" className="shrink-0">
            <Link href={houseAccountsHref}>
              <HugeiconsIcon icon={ReceiptTextIcon} size={16} strokeWidth={1.5} />
              {th('title')}
            </Link>
          </Button>
        )}

        <div className="relative shrink-0">
          <Button
            variant="outline"
            size="icon"
            aria-label={tc('aria.soundSettings')}
            onPointerDown={handleSoundPointerDown}
            onPointerUp={handleSoundPointerUp}
            onPointerLeave={handleSoundPointerLeave}
            className={cn(
              'h-9 w-9 select-none',
              soundEnabled && 'text-accent border-accent bg-accent-muted',
            )}
            title={soundEnabled ? tc('soundEnabled') : tc('soundDisabled')}
          >
            {soundEnabled ? (
              <HugeiconsIcon icon={VolumeHighIcon} size={16} strokeWidth={1.5} />
            ) : (
              <HugeiconsIcon icon={VolumeOffIcon} size={16} strokeWidth={1.5} />
            )}
          </Button>

          {/* Sound picker popover - opens on long press */}
          {showSoundPicker && <SoundPicker onClose={() => setShowSoundPicker(false)} />}
        </div>
      </div>
    </div>
  );
}
