'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon, Download01Icon, Share03Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Item, ItemActions, ItemContent, ItemMedia, ItemTitle } from '@/components/ui/item';
import { useAppShell, useLayer } from '@/components/tenant/app-shell/app-shell-context';
import { isIosSafari, isStandalone } from '@/lib/platform';
import { cn } from '@/lib/utils';

// beforeinstallprompt is not in the standard lib DOM types.
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'attabl-install-dismissed';

// Module-level early capture: on a slow tablet Chrome can fire
// beforeinstallprompt while the heavy admin shell is still hydrating, before
// any useEffect listener exists - the event would be lost for the whole page
// load. Capturing at module evaluation narrows that window to almost nothing.
let earlyCaptured: BeforeInstallPromptEvent | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    earlyCaptured = e as BeforeInstallPromptEvent;
  });
}

/**
 * Dismissible "install this app" prompt. Appears only when the browser fires
 * beforeinstallprompt (installable, not already installed) and the user has not
 * dismissed it before. Uses the accent Button, whose token resolves per shell
 * (blue in admin, brand lime in the storefront), so no hardcoded color and no
 * admin-lime violation. Styling uses app-* tokens so it adapts to light/dark.
 *
 * className lets each mount offset itself above any fixed bottom bar (e.g. the
 * admin bottom-nav) so two fixed elements never overlap.
 */
export function InstallPrompt({ className, label }: { className?: string; label: string }) {
  const t = useTranslations('installPrompt');
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    // Already installed (standalone) or previously dismissed: never show.
    if (isStandalone()) return;
    // Propose sur tablette et telephone seulement: sur un ordinateur, la carte
    // "sur cette tablette" recouvrait les boutons de la page.
    if (!window.matchMedia('(pointer: coarse)').matches) return;
    try {
      if (localStorage.getItem(DISMISS_KEY) === '1') return;
    } catch {
      // localStorage blocked: fall through, the prompt is best-effort.
    }

    // Pick up an event that fired before this component mounted (early capture).
    // Deferred to a microtask so the effect does not set state synchronously.
    if (earlyCaptured) {
      const captured = earlyCaptured;
      earlyCaptured = null;
      queueMicrotask(() => setDeferred(captured));
    }

    const onPrompt = (e: Event) => {
      e.preventDefault();
      // Re-check dismissal here, not just at mount: the browser can fire this
      // again later in the same session, and a dismissed prompt must stay gone.
      try {
        if (localStorage.getItem(DISMISS_KEY) === '1') return;
      } catch {
        // localStorage blocked: show rather than silently never offering install.
      }
      setDeferred(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setDeferred(null);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (!deferred) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // ignore: dismissal just won't persist across reloads.
    }
    setDeferred(null);
  };

  const install = async () => {
    try {
      await deferred.prompt();
      await deferred.userChoice;
    } catch {
      // The prompt can only be used once; drop it either way.
    }
    setDeferred(null);
  };

  return (
    <Item
      variant="outline"
      size="sm"
      className={cn(
        'fixed inset-x-4 bottom-4 z-40 mx-auto max-w-sm flex-nowrap gap-3 rounded-xl border-app-border bg-app-elevated p-3 shadow-lg sm:inset-x-auto sm:right-4',
        className,
      )}
      role="region"
      aria-label={label}
    >
      <ItemMedia variant="icon">
        <HugeiconsIcon icon={Download01Icon} strokeWidth={1.5} aria-hidden />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="font-normal text-app-text">{label}</ItemTitle>
      </ItemContent>
      <ItemActions className="shrink-0">
        <Button size="sm" onClick={install} className="h-9">
          {t('install')}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={dismiss}
          aria-label={t('close')}
          className="h-9 w-9"
        >
          <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.5} />
        </Button>
      </ItemActions>
    </Item>
  );
}

const SHEET_PAUSE_MS = 14 * 24 * 60 * 60 * 1000;
/** Laisse l'ecran s'afficher avant de proposer d'installer. */
const SHEET_OFFER_DELAY_MS = 1200;

// Les cles portent le slug: la vitrine est aussi servie sur le domaine principal,
// ou tous les restaurants partagent le meme stockage.
const sheetKeys = (slug: string) => ({
  last: `attabl-install-sheet-last:${slug}`,
  visits: `attabl-install-sheet-visits:${slug}`,
  counted: `attabl-install-sheet-counted:${slug}`,
  ordered: `attabl-install-sheet-ordered:${slug}`,
});

// Seuls l'accueil, la carte et la liste des commandes: jamais sur la
// confirmation ni le suivi d'une commande (elle recouvrirait l'information).
const OFFER_PATH = /^(\/sites\/[^/]+)?(\/(menu|orders))?\/?$/;

function shouldOfferSheet(pathname: string, slug: string): boolean {
  if (!OFFER_PATH.test(pathname)) return false;
  const keys = sheetKeys(slug);
  try {
    const last = Number(localStorage.getItem(keys.last)) || 0;
    if (Date.now() - last < SHEET_PAUSE_MS) return false;
    // Deuxieme visite (une visite = un onglet), ou commande envoyee.
    if (!sessionStorage.getItem(keys.counted)) {
      sessionStorage.setItem(keys.counted, '1');
      localStorage.setItem(
        keys.visits,
        String((Number(localStorage.getItem(keys.visits)) || 0) + 1),
      );
    }
    const visits = Number(localStorage.getItem(keys.visits)) || 0;
    return visits >= 2 || sessionStorage.getItem(keys.ordered) === '1';
  } catch {
    // Stockage bloque: on ne harcele pas, on n'invite pas.
    return false;
  }
}

/**
 * Invitation a installer l'app, en feuille du bas (vitrine du restaurant).
 * Android/Chrome: bouton "Installer" branche sur `beforeinstallprompt`. Safari
 * iOS: les deux gestes a faire (Partager, puis Sur l'ecran d'accueil), car
 * Safari n'a pas d'API d'installation; jamais dans les navigateurs integres
 * (WhatsApp, Instagram...), ou ces gestes n'existent pas. Une fois tous les
 * 14 jours au plus, a la deuxieme visite ou au retour sur l'accueil apres une commande, jamais
 * si l'app est installee.
 */
export function InstallSheet({ tenantName, slug }: { tenantName: string; slug: string }) {
  const t = useTranslations('installPrompt');
  const { platform } = useAppShell();
  const pathname = usePathname() ?? '';
  // Evenement capte avant le montage. Rien de rendu ne depend de `deferred`
  // tant que la feuille est fermee: pas d'ecart d'hydratation.
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(() => earlyCaptured);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      earlyCaptured = e as BeforeInstallPromptEvent;
      setDeferred(earlyCaptured);
    };
    const onInstalled = () => {
      earlyCaptured = null;
      setDeferred(null);
      setOpen(false);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  useEffect(() => {
    // Commande envoyee: on proposera au retour sur l'accueil, pas ici.
    if (pathname.includes('/order-confirmed')) {
      try {
        sessionStorage.setItem(sheetKeys(slug).ordered, '1');
      } catch {
        // ignore: pas d'invitation apres commande, sans gravite.
      }
    }
    if (open || isStandalone()) return;
    const installable =
      (platform === 'ios' && isIosSafari(navigator.userAgent)) ||
      (platform === 'android' && deferred !== null);
    if (!installable) return;
    const timer = setTimeout(() => {
      if (shouldOfferSheet(pathname, slug)) setOpen(true);
    }, SHEET_OFFER_DELAY_MS);
    return () => clearTimeout(timer);
  }, [pathname, platform, deferred, open, slug]);

  const close = () => {
    try {
      localStorage.setItem(sheetKeys(slug).last, String(Date.now()));
    } catch {
      // ignore: l'invitation pourra revenir plus tot, sans gravite.
    }
    setOpen(false);
  };

  // Ouverte sans geste de l'utilisateur: pas d'entree d'historique (Chrome les saute).
  useLayer(open, close, { pushOnOpen: false });

  const install = async () => {
    if (deferred) {
      try {
        await deferred.prompt();
        await deferred.userChoice;
      } catch {
        // L'invite ne sert qu'une fois: on la lache dans tous les cas.
      }
      earlyCaptured = null;
      setDeferred(null);
    }
    close();
  };

  return (
    <Sheet open={open} onOpenChange={(next) => !next && close()}>
      <SheetContent
        side="bottom"
        className="mx-auto max-w-lg rounded-t-2xl bg-white"
        // Pas de focus visible sur "Plus tard" a l'ouverture; Tab y mene toujours.
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <SheetHeader className="text-left">
          <SheetTitle>{t('installAppShort')}</SheetTitle>
          <SheetDescription>{t('sheetBody', { name: tenantName })}</SheetDescription>
        </SheetHeader>
        {platform === 'ios' ? (
          <p className="mt-4 flex items-center gap-2 text-sm text-[var(--color-ink)]">
            <HugeiconsIcon icon={Share03Icon} size={20} strokeWidth={1.5} className="shrink-0" />
            {t('iosHowTo')}
          </p>
        ) : null}
        <SheetFooter className="mt-4 flex-col gap-2 sm:flex-col sm:space-x-0">
          {platform === 'ios' ? null : (
            <Button onClick={install} className="h-12 w-full">
              {t('installAppShort')}
            </Button>
          )}
          <Button variant="ghost" onClick={close} className="h-11 w-full">
            {t('later')}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
