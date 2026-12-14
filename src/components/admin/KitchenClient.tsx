'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { VolumeOffIcon, WifiDisconnected01Icon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { useKitchenData } from '@/hooks/useKitchenData';
import { KDS_SOUND_UNLOCKED_KEY, useKitchenAutoReload } from '@/hooks/useKitchenAutoReload';
import { usePermissions } from '@/hooks/usePermissions';
import { isAudioRunning, resumeAudio } from '@/contexts/SoundContext';
import { useContextualShortcuts } from '@/hooks/useContextualShortcuts';
import { Button } from '@/components/ui/button';
import KitchenFilters from '@/components/features/kitchen/KitchenFilters';
import KitchenBoard from '@/components/features/kitchen/KitchenBoard';
import FooterSummaryBar from '@/components/features/kitchen/FooterSummaryBar';
import { KitchenSkeleton } from '@/components/admin/kitchen/KitchenSkeleton';
import type { ShortcutDefinition } from '@/hooks/useKeyboardShortcuts';
import type { OrderStatus, KDSZoneFilter } from '@/types/admin.types';

interface KitchenClientProps {
  tenantId: string;
  tenantName?: string;
  barDisplayEnabled?: boolean;
  /** Version servie avec la page (APP_VERSION) : rechargement automatique. */
  appVersion?: string;
}

export default function KitchenClient({
  tenantId,
  tenantName,
  barDisplayEnabled = false,
  appVersion,
}: KitchenClientProps) {
  const t = useTranslations('kitchen');
  const tc = useTranslations('common');
  const { can } = usePermissions();

  const ts = useTranslations('shortcuts');
  // Vue du chef: qui suit la cuisine ET modifie la carte (chef, gerant,
  // proprietaire par defaut). Un cuisinier suit sans cette vue.
  const isChefView = can('kitchen.track') && can('menu.edit');

  // Zone filter state - persisted per tenant in localStorage.
  // SSR default is 'all'; the stored value is hydrated in a useEffect after mount
  // to avoid hydration mismatch (server cannot read localStorage).
  const [zoneFilter, setZoneFilter] = useState<KDSZoneFilter>('all');

  useEffect(() => {
    let initial: KDSZoneFilter = 'all';
    try {
      const stored = localStorage.getItem(`kds_zone_${tenantId}`);
      if (stored) initial = stored as KDSZoneFilter;
    } catch {
      // localStorage unavailable (private mode, embedded contexts) - keep default
    }
    // Hydrating from localStorage after SSR default - the documented pattern for
    // avoiding hydration mismatch. One setState per mount, not a render cascade.

    setZoneFilter(initial);
  }, [tenantId]);

  const handleZoneChange = useCallback(
    (zone: KDSZoneFilter) => {
      setZoneFilter(zone);
      try {
        localStorage.setItem(`kds_zone_${tenantId}`, zone);
      } catch {
        // Storage write failed - state still updates in memory
      }
    },
    [tenantId],
  );

  const kitchen = useKitchenData({
    tenantId,
    barDisplayEnabled,
    zoneFilter,
  });

  // Nouvelle version servie : l'ecran se recharge seul, hors geste en cours.
  useKitchenAutoReload(appVersion, kitchen.isBusy);

  // -- Sound unlock interstitial (browser blocks audio until user gesture) --
  // SSR default is false; sessionStorage is hydrated post-mount.
  const [soundUnlocked, setSoundUnlocked] = useState(false);
  // "Plus tard" reduit le bandeau a un rappel discret jusqu'a la prochaine visite.
  const [soundBannerDismissed, setSoundBannerDismissed] = useState(false);

  useEffect(() => {
    let initial = false;
    try {
      initial = sessionStorage.getItem(KDS_SOUND_UNLOCKED_KEY) === 'true' && isAudioRunning();
    } catch {
      // sessionStorage unavailable
    }
    // Same hydration-from-storage pattern as zoneFilter above.

    setSoundUnlocked(initial);
  }, []);

  // Retour sur l'onglet (reveil de la tablette): si le navigateur a coupe le son
  // entre-temps, le bandeau revient. Sans cela, la cuisine reste muette sans le savoir.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || isAudioRunning()) return;
      setSoundUnlocked(false);
      try {
        sessionStorage.removeItem(KDS_SOUND_UNLOCKED_KEY);
      } catch {
        // sessionStorage unavailable
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const handleUnlock = useCallback(() => {
    resumeAudio();
    setSoundUnlocked(true);
    try {
      sessionStorage.setItem(KDS_SOUND_UNLOCKED_KEY, 'true');
    } catch {
      // Storage write failed
    }
  }, []);

  // -- Search state --
  const [searchQuery, setSearchQuery] = useState('');

  // -- Footer filter state --
  const [footerFilter, setFooterFilter] = useState<OrderStatus | 'all'>('all');

  // Flat sorted list of all orders for the board
  const boardOrders = useMemo(() => {
    let filtered = kitchen.allOrders;
    if (footerFilter !== 'all') {
      filtered = filtered.filter((o) => o.status === footerFilter);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      filtered = filtered.filter(
        (o) =>
          o.customer_name?.toLowerCase().includes(q) ||
          o.table_number?.toString().includes(q) ||
          o.id.toLowerCase().includes(q),
      );
    }
    return filtered;
  }, [kitchen.allOrders, footerFilter, searchQuery]);

  // -- Wake lock: prevent tablet screen from sleeping during KDS use --
  useEffect(() => {
    let wakeLock: WakeLockSentinel | null = null;

    async function requestWakeLock() {
      try {
        if ('wakeLock' in navigator) {
          wakeLock = await navigator.wakeLock.request('screen');
        }
      } catch {
        // Wake lock not supported or denied - silently ignore
      }
    }

    requestWakeLock();

    // Re-request on visibility change (wake lock is released when tab is hidden)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      wakeLock?.release();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // -- Contextual keyboard shortcuts --
  const shortcuts = useMemo<ShortcutDefinition[]>(
    () => [
      {
        id: 'kds-advance',
        label: ts('advanceTicket'),
        section: 'contextual',
        keys: ['n'],
        action: () => {
          const first = kitchen.pendingOrders[0];
          if (first) kitchen.handleStatusChange(first.id, 'preparing');
        },
      },
      {
        id: 'kds-all-ready',
        label: ts('markAllReady'),
        section: 'contextual',
        keys: ['r'],
        action: () => {
          const first = kitchen.preparingOrders[0];
          if (first) {
            const itemIds = (first.items || []).map((i: { id: string }) => i.id);
            if (itemIds.length > 0) kitchen.markAllItemsReady(first.id, itemIds);
          }
        },
      },
    ],
    [ts, kitchen],
  );
  useContextualShortcuts(shortcuts);

  const [viewMode, setViewMode] = useState<'active' | 'completed'>('active');
  // Le nouvel essai peut durer une dizaine de secondes: le bouton le montre.
  const [retrying, setRetrying] = useState(false);
  const isFs = kitchen.isFullscreen;

  const safeAreaStyle = isFs
    ? {
        padding:
          'env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)',
      }
    : undefined;

  const containerClass = isFs ? 'fixed inset-0 z-[200]' : 'h-full';

  if (kitchen.loading) {
    return <KitchenSkeleton className={containerClass} style={safeAreaStyle} />;
  }

  // Aucune commande n'a jamais pu etre lue: une liste vide dirait "Aucune
  // commande active" alors que des commandes attendent peut-etre. Etat
  // d'erreur distinct; le rechargement automatique continue en fond.
  if (kitchen.stale && !kitchen.hasLoaded) {
    return (
      <div
        className={`${containerClass} bg-app-bg text-app-text flex flex-col items-center justify-center gap-4 px-6 text-center`}
        style={safeAreaStyle}
      >
        <HugeiconsIcon
          size={40}
          icon={WifiDisconnected01Icon}
          strokeWidth={1.5}
          className="text-[var(--destructive)]"
        />
        <div role="alert" className="space-y-1">
          <p className="text-base font-semibold text-app-text">{t('loadFailedTitle')}</p>
          <p className="text-sm text-app-text-secondary">{t('loadFailedDesc')}</p>
        </div>
        <div className="flex flex-wrap justify-center gap-3">
          <Button
            type="button"
            className="min-h-[44px]"
            disabled={retrying}
            aria-busy={retrying}
            onClick={() => {
              setRetrying(true);
              void kitchen.loadOrders().finally(() => setRetrying(false));
            }}
          >
            {retrying ? tc('loading') : tc('retry')}
          </Button>
          <Button type="button" variant="outline" className="min-h-[44px]" onClick={kitchen.goBack}>
            {tc('back')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`${containerClass} @container bg-app-bg text-app-text flex flex-col overflow-hidden`}
      style={safeAreaStyle}
    >
      {!soundUnlocked && !soundBannerDismissed && (
        // Bandeau, pas un ecran qui cache les commandes: la cuisine continue de
        // voir les tickets, et sait que rien ne sonnera tant qu'on n'a pas
        // appuye (le navigateur exige un geste pour jouer un son).
        <div role="status" aria-live="polite" className="flex shrink-0">
          <Button
            type="button"
            onClick={handleUnlock}
            className="h-auto min-h-[48px] flex-1 whitespace-normal rounded-none bg-[var(--destructive)] px-4 py-2 text-sm font-semibold text-[var(--destructive-foreground)] hover:bg-[var(--destructive)]/90"
          >
            <HugeiconsIcon
              size={20}
              icon={VolumeOffIcon}
              strokeWidth={1.5}
              className="shrink-0"
              aria-hidden
            />
            {t('soundOff')}
          </Button>
          <Button
            type="button"
            onClick={() => setSoundBannerDismissed(true)}
            className="h-auto min-h-[48px] shrink-0 rounded-none bg-[var(--destructive)] px-3 text-sm text-[var(--destructive-foreground)] underline hover:bg-[var(--destructive)]/90"
          >
            {t('soundOffDismiss')}
          </Button>
        </div>
      )}

      {!soundUnlocked && soundBannerDismissed && (
        <div className="flex shrink-0 justify-end px-3 pt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleUnlock}
            title={t('soundOff')}
            aria-label={t('soundOff')}
            className="min-h-[44px] gap-1.5"
          >
            <HugeiconsIcon size={16} icon={VolumeOffIcon} strokeWidth={1.5} aria-hidden />
            {t('soundOffShort')}
          </Button>
        </div>
      )}

      {kitchen.stale && (
        // OFF-04. Un ecran fige qui affiche une heure de mise a jour fraiche fait
        // croire au chef qu'aucune commande n'arrive. Tant que la resynchro
        // echoue, on le dit, avec l'heure du dernier succes REEL.
        <div
          role="status"
          className="bg-[var(--destructive)] px-4 py-2 text-center text-sm font-medium text-[var(--destructive-foreground)]"
        >
          {t('staleScreen', {
            time: kitchen.lastUpdate.toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            }),
          })}
        </div>
      )}

      <KitchenFilters
        activeCount={kitchen.totalActive}
        completedToday={kitchen.completedToday}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        isFullscreen={kitchen.isFullscreen}
        toggleFullscreen={kitchen.toggleFullscreen}
        goBack={kitchen.goBack}
        isChefView={isChefView}
        barDisplayEnabled={barDisplayEnabled}
        zoneFilter={zoneFilter}
        onZoneFilterChange={handleZoneChange}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      <KitchenBoard
        orders={viewMode === 'completed' ? kitchen.completedOrders : boardOrders}
        showMockData={kitchen.showMockData}
        onStatusChange={kitchen.handleStatusChange}
        onUpdateItemStatus={kitchen.updateItemStatus}
        onMarkAllReady={kitchen.markAllItemsReady}
        onSetCourseHeld={kitchen.setCourseHeld}
        onUpdate={kitchen.loadOrders}
        isChefView={isChefView}
        zoneFilter={zoneFilter}
        barDisplayEnabled={barDisplayEnabled}
      />

      <FooterSummaryBar
        orders={kitchen.allOrders}
        activeFilter={footerFilter}
        onFilterChange={setFooterFilter}
        tenantName={tenantName}
      />
    </div>
  );
}
