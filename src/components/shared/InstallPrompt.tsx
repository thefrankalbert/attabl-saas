'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Download01Icon, Share03Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useAppShell, useLayer } from '@/components/tenant/app-shell/app-shell-context';
import { detectClientPlatform, isIosSafari, isStandalone } from '@/lib/platform';

// beforeinstallprompt is not in the standard lib DOM types.
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// Module-level early capture: Chrome can fire beforeinstallprompt while the
// heavy admin shell is still hydrating, long before the settings dialog is
// opened - the event would be lost for the whole page load. The admin shell
// imports this module statically (through SettingsDialog): keep it that way.
let earlyCaptured: BeforeInstallPromptEvent | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    earlyCaptured = e as BeforeInstallPromptEvent;
  });
  window.addEventListener('appinstalled', () => {
    earlyCaptured = null;
  });
}

/**
 * The one place to install the admin app: "Mon compte" in the settings dialog,
 * open to every role. Rendered client side only (inside a dialog).
 */
export function InstallAppSetting() {
  const t = useTranslations('installPrompt');
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(() => earlyCaptured);
  const [installed, setInstalled] = useState(() => isStandalone());

  useEffect(() => {
    // The module listeners above were registered first: earlyCaptured is up to date.
    const onPrompt = () => setDeferred(earlyCaptured);
    const onInstalled = () => setInstalled(true);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    try {
      await deferred?.prompt();
      await deferred?.userChoice;
    } catch {
      // The prompt can only be used once; drop it either way.
    }
    earlyCaptured = null;
    setDeferred(null);
  };

  const help = installed
    ? t('installed')
    : deferred
      ? t('adminBody')
      : detectClientPlatform() === 'ios' && isIosSafari(navigator.userAgent)
        ? t('iosHowTo')
        : t('unavailable');

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-[var(--muted-foreground)]">{t('installAppShort')}</p>
      <p className="text-[13px] text-[var(--muted-foreground)]">{help}</p>
      {!installed && deferred && (
        <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={install}>
          <HugeiconsIcon icon={Download01Icon} size={14} strokeWidth={1.5} />
          {t('installAppShort')}
        </Button>
      )}
    </div>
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
        ) : (
          <Button onClick={install} className="mt-4 h-12 w-full">
            {t('installAppShort')}
          </Button>
        )}
        <Button variant="ghost" onClick={close} className="mt-2 h-11 w-full">
          {t('later')}
        </Button>
      </SheetContent>
    </Sheet>
  );
}
