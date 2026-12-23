'use client';

import { useCallback, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { useIdleTimeout } from '@/hooks/useIdleTimeout';

const ScreenLock = dynamic(() => import('./ScreenLock').then((mod) => mod.ScreenLock), {
  ssr: false,
});

// Le verrou vit dans le stockage du navigateur : il survit au rechargement et
// s'applique aux autres onglets du meme appareil. En memoire seulement,
// recharger la page suffisait a passer le mot de passe (constat A3, 23/12/2026).
const CLE_VERROU = 'attabl-ecran-verrouille';
const EVENEMENT_VERROU = 'attabl-ecran-verrouille';

function lireVerrou(): boolean {
  try {
    return localStorage.getItem(CLE_VERROU) === '1';
  } catch {
    return false;
  }
}

function ecrireVerrou(verrouille: boolean): void {
  try {
    if (verrouille) localStorage.setItem(CLE_VERROU, '1');
    else localStorage.removeItem(CLE_VERROU);
  } catch {
    // Stockage indisponible : l'evenement ci-dessous garde l'onglet coherent.
  }
  window.dispatchEvent(new Event(EVENEMENT_VERROU));
}

function ecouterVerrou(rappel: () => void): () => void {
  // 'storage' : les autres onglets ; EVENEMENT_VERROU : cet onglet.
  window.addEventListener('storage', rappel);
  window.addEventListener(EVENEMENT_VERROU, rappel);
  return () => {
    window.removeEventListener('storage', rappel);
    window.removeEventListener(EVENEMENT_VERROU, rappel);
  };
}

interface AdminIdleWrapperProps {
  children: React.ReactNode;
  idleTimeoutMinutes: number | null;
  screenLockMode: 'overlay' | 'password';
  tenantName: string;
}

export function AdminIdleWrapper({
  children,
  idleTimeoutMinutes,
  screenLockMode,
  tenantName,
}: AdminIdleWrapperProps) {
  const verrouStocke = useSyncExternalStore(ecouterVerrou, lireVerrou, () => false);
  const isLocked = !!idleTimeoutMinutes && idleTimeoutMinutes > 0 && verrouStocke;

  const handleLock = useCallback(() => ecrireVerrou(true), []);
  const handleUnlock = useCallback(() => ecrireVerrou(false), []);

  const { isWarning, remainingSeconds } = useIdleTimeout({
    timeoutMinutes: idleTimeoutMinutes,
    onLock: handleLock,
    warningSeconds: 60,
    paused: isLocked,
  });

  return (
    <>
      <ScreenLock
        mode={screenLockMode}
        isLocked={isLocked}
        onUnlock={handleUnlock}
        tenantName={tenantName}
        isWarning={isWarning}
        remainingSeconds={remainingSeconds}
      />
      {children}
    </>
  );
}
