'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { useIdleTimeout } from '@/hooks/useIdleTimeout';
import { createClient } from '@/lib/supabase/client';

const ScreenLock = dynamic(() => import('./ScreenLock').then((mod) => mod.ScreenLock), {
  ssr: false,
});

// Le verrou vit dans le stockage du navigateur : il survit au rechargement et
// s'applique aux autres onglets du meme appareil. En memoire seulement,
// recharger la page suffisait a passer le mot de passe (constat A3, 23/12/2026).
const CLE_VERROU = 'attabl-ecran-verrouille';
const EVENEMENT_VERROU = 'attabl-ecran-verrouille';

// La valeur stockee est l'identifiant de la session qui a verrouille : une
// nouvelle connexion (autre session) n'est pas bloquee par un ancien verrou.
// VERROU_SANS_SESSION : session inconnue au moment du verrou, vaut pour toutes.
const VERROU_SANS_SESSION = '?';

// Copie en memoire : si le navigateur refuse le stockage (certains modes
// prives), le verrou tient quand meme dans cet onglet, comme avant.
let verrouMemoire: string | null = null;
let stockageOk = true;

function lireVerrou(): string | null {
  if (!stockageOk) return verrouMemoire;
  try {
    return localStorage.getItem(CLE_VERROU);
  } catch {
    return verrouMemoire;
  }
}

function ecrireVerrou(valeur: string | null): void {
  verrouMemoire = valeur;
  try {
    if (valeur !== null) localStorage.setItem(CLE_VERROU, valeur);
    else localStorage.removeItem(CLE_VERROU);
    stockageOk = true;
  } catch {
    stockageOk = false;
  }
  window.dispatchEvent(new Event(EVENEMENT_VERROU));
}

/** Verrouille si le verrou stocke vient de cette session, ou si on ne peut pas le savoir. */
export function verrouActif(stocke: string | null, sessionId: string | null): boolean {
  if (stocke === null) return false;
  if (!sessionId) return true;
  return stocke === sessionId || stocke === VERROU_SANS_SESSION;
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
  const verrouStocke = useSyncExternalStore(ecouterVerrou, lireVerrou, () => null);
  // null tant que la session n'est pas lue : un verrou stocke s'applique alors.
  const [sessionId, setSessionId] = useState<string | null>(null);
  useEffect(() => {
    let actif = true;
    const supabase = createClient();
    const relire = () => {
      supabase.auth
        .getClaims()
        .then(({ data }) => {
          const id = data?.claims?.session_id;
          if (actif) setSessionId(typeof id === 'string' ? id : '');
        })
        .catch(() => {
          if (actif) setSessionId('');
        });
    };
    relire();
    // Connexion, deconnexion ou session changee dans un autre onglet : relue,
    // pour ne jamais verrouiller ni juger avec un identifiant perime.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(() => relire());
    return () => {
      actif = false;
      subscription.unsubscribe();
    };
  }, []);
  const isLocked =
    !!idleTimeoutMinutes && idleTimeoutMinutes > 0 && verrouActif(verrouStocke, sessionId);

  const handleLock = useCallback(() => ecrireVerrou(sessionId || VERROU_SANS_SESSION), [sessionId]);
  const handleUnlock = useCallback(() => ecrireVerrou(null), []);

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
