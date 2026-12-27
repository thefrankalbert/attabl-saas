'use client';

import { useState, useCallback, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { logger } from '@/lib/logger';
import { useDisplayCurrency, type DisplayCurrency } from '@/contexts/CurrencyContext';
import { browserStorage } from '@/lib/browser-storage';
import { noopSubscribe } from '@/lib/utils/noop-subscribe';
import type { QRScanResult } from '@/components/tenant/QRScanner';
import { saveScannedTable } from '@/hooks/useScannedTable';
import { useAppShell, useLayer } from '@/components/tenant/app-shell/app-shell-context';
import { useStorefrontHref } from '@/lib/storefront-href';

// Persisted notification preference (per device). '1' = on, '0' = off.
const NOTIF_PREF_KEY = 'attabl_notif_pref';

export function useClientSettings(tenantSlug: string) {
  const router = useRouter();
  const href = useStorefrontHref(tenantSlug);
  const { displayCurrency, setDisplayCurrency, supportedCurrencies } = useDisplayCurrency();

  // Notifications
  const notificationsSupported = useSyncExternalStore(
    noopSubscribe,
    () => 'Notification' in window,
    () => false,
  );
  const browserGranted = useSyncExternalStore(
    noopSubscribe,
    () => 'Notification' in window && Notification.permission === 'granted',
    () => false,
  );
  // Persisted preference (per device), read hydration-safe via the external
  // store: '1' = on, '0' = off, null = follow browser permission.
  const storedNotifPref = useSyncExternalStore(
    noopSubscribe,
    () => {
      try {
        return localStorage.getItem(NOTIF_PREF_KEY);
      } catch {
        return null;
      }
    },
    () => null,
  );
  const persistedPref = storedNotifPref === '1' ? true : storedNotifPref === '0' ? false : null;
  // In-session override (takes precedence until reload, when the store wins).
  const [userToggled, setUserToggled] = useState<boolean | null>(null);
  const notificationsEnabled = userToggled ?? persistedPref ?? browserGranted;

  // Past order count from localStorage (hydration-safe SSR default).
  const orderCount = useSyncExternalStore(
    noopSubscribe,
    () => {
      try {
        const raw = browserStorage.getItem(`attabl_${tenantSlug}_order_ids`);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? String(parsed.length) : '0';
      } catch {
        return '0';
      }
    },
    () => '0',
  );

  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);

  // Retour systeme: ferme la couche ouverte au lieu de quitter les reglages.
  useLayer(
    showPrivacyModal,
    useCallback(() => setShowPrivacyModal(false), []),
  );
  useLayer(
    showAboutModal,
    useCallback(() => setShowAboutModal(false), []),
  );
  useLayer(
    showHelpModal,
    useCallback(() => setShowHelpModal(false), []),
  );
  const scannerLayerId = useLayer(
    isScannerOpen,
    useCallback(() => setIsScannerOpen(false), []),
  );
  const { closeAndNavigate } = useAppShell();

  const setLanguage = useCallback((l: string) => {
    const newLocale = l === 'fr' ? 'fr-FR' : 'en-US';
    document.cookie = `NEXT_LOCALE=${newLocale};path=/;max-age=31536000;SameSite=Strict;Secure`;
    window.location.reload();
  }, []);

  const handleCurrencyChange = useCallback(
    (code: string) => setDisplayCurrency(code as DisplayCurrency),
    [setDisplayCurrency],
  );

  const toggleNotifications = useCallback(async () => {
    if (!notificationsSupported) return;
    if (!notificationsEnabled) {
      try {
        const isSecure =
          window.isSecureContext ||
          window.location.protocol === 'https:' ||
          window.location.hostname === 'localhost';
        if (!isSecure) return;
        const permission = await Notification.requestPermission();
        if (permission === 'granted') {
          setUserToggled(true);
          try {
            localStorage.setItem(NOTIF_PREF_KEY, '1');
          } catch {
            // ignore persistence failure
          }
        }
      } catch (error) {
        logger.error('Notification permission error', error);
      }
    } else {
      setUserToggled(false);
      try {
        localStorage.setItem(NOTIF_PREF_KEY, '0');
      } catch {
        // ignore persistence failure
      }
    }
  }, [notificationsEnabled, notificationsSupported]);

  const goToOrderHistory = useCallback(() => {
    router.push(href('/orders'));
  }, [router, href]);

  const handleQRScan = useCallback(
    (result: QRScanResult) => {
      if (result.tableNumber) saveScannedTable(tenantSlug, result.tableNumber, result.tableToken);
      setIsScannerOpen(false);
      const target = result.menuSlug
        ? href(
            `/menu?menu=${encodeURIComponent(result.menuSlug)}${result.tableNumber ? `&table=${encodeURIComponent(result.tableNumber)}` : ''}`,
          )
        : result.tableNumber
          ? href(`/menu?table=${encodeURIComponent(result.tableNumber)}`)
          : href('/menu');
      if (!closeAndNavigate(scannerLayerId, target)) router.push(target);
    },
    [router, tenantSlug, href, closeAndNavigate, scannerLayerId],
  );

  return {
    displayCurrency,
    supportedCurrencies,
    notificationsSupported,
    notificationsEnabled,
    orderCount,
    showPrivacyModal,
    setShowPrivacyModal,
    showAboutModal,
    setShowAboutModal,
    showHelpModal,
    setShowHelpModal,
    isScannerOpen,
    setIsScannerOpen,
    setLanguage,
    handleCurrencyChange,
    toggleNotifications,
    goToOrderHistory,
    handleQRScan,
  };
}
