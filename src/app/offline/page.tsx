import type { Metadata } from 'next';
import { ErrorLayout } from '@/components/shared/ErrorLayout';
import { OfflineActions } from './OfflineActions';

// Offline fallback document. Precached by the service worker (serwist.config.js
// additionalPrecacheEntries) so a navigation attempted with no network still
// renders a real page. Kept fully static and i18n-free so it never depends on a
// server request to render - it must work with zero connectivity.
// Vue par TOUS (sw.ts: toute navigation sans reseau, vitrine du restaurant
// comprise): le texte principal parle au client, une ligne a part a l'equipe.
export const metadata: Metadata = {
  title: 'Hors ligne - ATTABL',
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  return (
    <ErrorLayout
      variant="public"
      eyebrow="Hors ligne"
      title="Pas de réseau pour l'instant."
      description="Vérifiez votre Wi-Fi ou vos données mobiles. La page se recharge toute seule dès que le réseau revient."
      actions={<OfflineActions />}
      footer={
        <p className="max-w-[44ch] text-sm text-encre/60 dark:text-white/60">
          Pour l&apos;équipe : les commandes déjà prises restent sur cet appareil et partent au
          retour du réseau.
        </p>
      }
    />
  );
}
