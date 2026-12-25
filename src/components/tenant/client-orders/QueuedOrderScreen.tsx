'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Alert02Icon, ArrowLeft02Icon, CloudUploadIcon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/contexts/TenantContext';
import { useStorefrontHref } from '@/lib/storefront-href';
import { isServerRefusal, readGuestOutcome, type GuestOutcome } from '@/lib/offline/guest-outcome';

/**
 * Commande mise en file. Partage entre le panier (qui l'affiche sans rien charger,
 * reseau coupe) et la page de confirmation (rechargement).
 */
export function QueuedOrderScreen({
  refId,
  checking,
}: {
  /** client_request_id de la commande attendue. */
  refId: string | null;
  /** Envoi parti sans reponse : le serveur l'a peut-etre deja. */
  checking: boolean;
}) {
  const { slug: tenantSlug } = useTenant();
  const t = useTranslations('tenant');
  const locale = useLocale();
  const router = useRouter();
  const href = useStorefrontHref(tenantSlug);
  const menuPath = href('/menu');

  // Commande en file : attendre la preuve de son sort (ecrite par
  // useOrderOutbox), sans aucune requete. Arrivee : ecran "Commande passee".
  const [lost, setLost] = useState<GuestOutcome | null>(null);
  useEffect(() => {
    if (!refId || lost) return;
    const check = () => {
      const outcome = readGuestOutcome(refId);
      if (!outcome) return;
      // Reseau retombe : la navigation chargerait une page d'erreur a la place de
      // cet ecran. On reste, et on reessaie a la seconde suivante.
      if (outcome.orderId && !navigator.onLine) return;
      window.clearInterval(timer);
      if (!outcome.orderId) return setLost(outcome);
      const validation = outcome.awaitingValidation ? '&validation=1' : '';
      router.replace(href(`/order-confirmed?orderId=${outcome.orderId}${validation}`));
    };
    const timer = window.setInterval(check, 1000);
    check();
    return () => window.clearInterval(timer);
  }, [refId, lost, href, router]);

  // Sans refus net du serveur, il a peut-etre la commande: ne pas dire "non envoyee".
  const refused = isServerRefusal(lost?.reason);
  // Phrases du serveur redigees en francais ; jamais un code ("http_500").
  const reason = refused && locale.startsWith('fr') ? lost?.reason : null;
  return (
    <div className="flex h-full flex-col bg-white">
      <div className="relative flex flex-1 flex-col items-center justify-center px-7 text-center">
        <div className="relative flex h-[92px] w-[92px] items-center justify-center rounded-full bg-[var(--color-ink)]">
          <HugeiconsIcon
            icon={lost ? Alert02Icon : CloudUploadIcon}
            size={44}
            strokeWidth={1.5}
            className="h-11 w-11 text-white"
          />
        </div>
        <h1 className="mt-[26px] text-[24px] font-semibold tracking-[-0.7px] text-[var(--color-ink)]">
          {lost
            ? t(refused ? 'orderRefusedTitle' : 'orderUnconfirmedTitle')
            : t(checking ? 'orderCheckingTitle' : 'orderQueuedTitle')}
        </h1>
        {(reason || (lost && !refused)) && (
          <p className="mt-2 max-w-[280px] text-[14px] font-semibold leading-[1.5] text-[var(--color-ink)]">
            {reason ?? t('orderUnconfirmedWhy')}
          </p>
        )}
        <p className="mt-2 max-w-[280px] text-[14px] leading-[1.5] text-[var(--color-ink-2)]">
          {lost ? t('orderRefusedSub') : t(checking ? 'orderCheckingSub' : 'orderQueuedSub')}
        </p>
      </div>
      <div
        className="flex flex-col gap-2.5 px-3.5 pt-3"
        style={{ paddingBottom: 'calc(80px + env(safe-area-inset-bottom, 0px))' }}
      >
        <Button
          asChild
          className="h-[54px] w-full justify-center gap-2 rounded-full bg-[var(--color-ink)] px-5 text-[15px] font-semibold text-white hover:bg-black"
        >
          <Link href={menuPath} data-nav-dir="back">
            <HugeiconsIcon icon={ArrowLeft02Icon} size={16} strokeWidth={1.5} className="h-4 w-4" />
            {t('backToMenu')}
          </Link>
        </Button>
        <Button
          asChild
          variant="ghost"
          className="h-12 w-full text-[13.5px] font-semibold text-[var(--color-ink-2)]"
        >
          <Link href={href()} data-nav-dir="back">
            {t('backHome')}
          </Link>
        </Button>
      </div>
    </div>
  );
}
