import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { HugeiconsIcon } from '@hugeicons/react';
import { RefreshIcon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { ErrorLayout, PUBLIC_CTA_PRIMARY } from '@/components/shared/ErrorLayout';

// Offline fallback document. Precached by the service worker (serwist.config.js
// additionalPrecacheEntries) so a navigation attempted with no network still
// renders a real page. Kept i18n-free, and usable from its HTML alone: it must
// work with zero connectivity.
// Vue par TOUS (sw.ts: toute navigation sans reseau, vitrine du restaurant
// comprise): le texte principal parle au client, une ligne a part a l'equipe.
export const metadata: Metadata = {
  title: 'Hors ligne - ATTABL',
  robots: { index: false, follow: false },
};

/**
 * Les fichiers JavaScript de la page ne sont pas precaches (voir
 * serwist.config.mjs), donc React ne se branche pas. Ce script part avec le HTML,
 * et la reponse precachee garde la CSP qui porte son nonce. Il recharge
 * l'adresse demandee des que le navigateur annonce le reseau, ou des que le
 * serveur repond (Wi-Fi connecte mais sans Internet : aucun evenement). Pas de
 * rechargement periodique : un lecteur d'ecran reprendrait la page a chaque fois.
 * Si le serveur repond mais que la page demandee echoue encore, on revient ici :
 * la sonde attend alors 2 minutes avant de recharger de nouveau.
 * Stockage refuse : le delai ne vit qu'en memoire, donc rien ne le garde d'un
 * rechargement a l'autre.
 * `attablPageHorsLigne` : pas de second message par-dessus (voir boot-guard.ts).
 */
const RELOAD_WHEN_BACK = `
attablPageHorsLigne = true;
addEventListener('online', function () { location.reload(); });
var reloadedAt = 0;
setInterval(function () {
  fetch('/api/version', { cache: 'no-store' }).then(function () {
    try { reloadedAt = Number(sessionStorage.getItem('attabl_offline_reload')) || reloadedAt; } catch (e) {}
    if (Date.now() - reloadedAt < 120000) return;
    reloadedAt = Date.now();
    try { sessionStorage.setItem('attabl_offline_reload', String(reloadedAt)); } catch (e) {}
    location.reload();
  }, function () {});
}, 15000);
`;

export default async function OfflinePage() {
  const nonce = (await headers()).get('x-csp-nonce') ?? undefined;
  return (
    <>
      <script nonce={nonce} dangerouslySetInnerHTML={{ __html: RELOAD_WHEN_BACK }} />
      <ErrorLayout
        variant="public"
        eyebrow="Hors ligne"
        title="Pas de réseau pour l'instant."
        description="Vérifiez votre Wi-Fi ou vos données mobiles. La page se recharge toute seule dès que le réseau revient."
        actions={
          <Button asChild className={PUBLIC_CTA_PRIMARY}>
            {/* href vide : recharge l'adresse affichee, meme sans JavaScript. */}
            <a href="">
              <HugeiconsIcon icon={RefreshIcon} size={16} strokeWidth={1.5} />
              Réessayer
            </a>
          </Button>
        }
        footer={
          <p className="max-w-[44ch] text-sm text-encre/60 dark:text-white/60">
            Pour l&apos;équipe : les commandes déjà prises restent sur cet appareil et partent au
            retour du réseau.
          </p>
        }
      />
    </>
  );
}
