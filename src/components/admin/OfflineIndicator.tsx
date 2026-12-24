'use client';

import { useState } from 'react';
import { WifiOff, RefreshCw, UploadCloud, AlertTriangle } from '@/lib/icons';
import { useTranslations } from 'next-intl';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useOrderOutbox } from '@/hooks/useOrderOutbox';
import { Button } from '@/components/ui/button';
import { RejectedOrdersDialog } from '@/components/admin/RejectedOrdersDialog';
import { cn } from '@/lib/utils';
import type { OutboxEntry } from '@/lib/offline/outbox';

export function OfflineIndicator() {
  const { isOnline, wasOffline } = useNetworkStatus();
  // Mounted app-wide in the admin layout, so this also drains the durable order
  // outbox on reconnect / refocus while the operator is anywhere in admin.
  const { pending, rejected, dismissRejected } = useOrderOutbox();
  const tc = useTranslations('common');

  const showRejected = rejected.length > 0;
  const showPending = pending > 0;

  if (isOnline && !wasOffline && !showPending && !showRejected) return null;

  return (
    // Rendu par AdminLayoutClient (`statusBar`) entre la barre du haut et
    // main#main-content, hors de la zone qui defile: en `fixed top-0` il
    // recouvrait la barre du haut; dans main il partait avec la page.
    <div className="flex shrink-0 flex-col">
      {(!isOnline || wasOffline) && (
        <div
          className={cn(
            'flex items-center justify-center gap-2 px-4 py-2 text-center text-sm font-medium transition-colors duration-300',
            isOnline && wasOffline ? 'bg-accent text-accent-text' : 'bg-app-bg text-app-text',
          )}
        >
          {isOnline ? (
            <>
              <RefreshCw className="h-4 w-4 shrink-0 animate-spin" />
              {tc('connectionRestored')}
            </>
          ) : (
            <>
              <WifiOff className="h-4 w-4 shrink-0" />
              {tc('offlineMode')}
            </>
          )}
        </div>
      )}

      {showPending && (
        <div className="flex items-center justify-center gap-2 bg-amber-500/15 px-4 py-2 text-center text-sm font-medium text-amber-500 ring-1 ring-amber-500/30">
          <UploadCloud className="h-4 w-4 shrink-0" />
          {/* Le compte est expose a part du libelle traduit: un test de bout en
              bout doit pouvoir lire le nombre sans dependre de la langue. */}
          <span data-testid="outbox-pending-count" className="sr-only">
            {pending}
          </span>
          {tc('outboxPending', { count: pending })}
        </div>
      )}

      {showRejected && <RejectedOrders entries={rejected} onDone={dismissRejected} />}
    </div>
  );
}

/** Demonte quand la liste se vide : la perte suivante n'ouvre pas la fenetre toute seule. */
function RejectedOrders({ entries, onDone }: { entries: OutboxEntry[]; onDone: () => void }) {
  const tc = useTranslations('common');
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        onClick={() => setOpen(true)}
        className="flex h-auto min-h-[44px] w-full items-center justify-center gap-2 whitespace-normal rounded-none bg-red-500/15 py-2 text-sm font-medium text-red-500 ring-1 ring-red-500/30 hover:bg-red-500/25 hover:text-red-500"
      >
        <AlertTriangle className="h-4 w-4 shrink-0" />
        <span>
          {tc('outboxRejected', { count: entries.length })}{' '}
          <span className="underline">{tc('rejectedOrders.view')}</span>
        </span>
      </Button>
      <RejectedOrdersDialog open={open} onOpenChange={setOpen} entries={entries} onDone={onDone} />
    </>
  );
}
