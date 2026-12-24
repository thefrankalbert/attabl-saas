'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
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
// Ecrit apres une deconnexion reussie : ne correspond a aucune session, donc la
// connexion suivante n'est pas bloquee (meme si le verrou valait '?').
const VERROU_DECONNECTE = 'deconnecte';
// Ecrit a la premiere lecture d'une nouvelle session quand un ancien verrou
// etranger est stocke : "aucun verrou depuis cette connexion". Hors ligne, la
// session est illisible ; ce marqueur evite alors de couvrir la caisse sans
// raison. Jamais une valeur vide : un onglet verrouille ne s'ouvre que par le
// mot de passe, toute autre valeur le recharge.
const VERROU_LIBRE = 'libre:';

const SONDE_DELAI_MS = 3000;
const SONDE_INTERVALLE_MS = 30_000;
const SONDE_VALIDE_MS = 30_000;

/**
 * Le serveur repond-il vraiment ? Une reponse 2xx, ou 429 (le serveur est la,
 * il limite), compte comme joignable. Un 5xx non : le deverrouillage, qui
 * passe par l'authentification, echouerait aussi.
 */
async function serveurJoignable(): Promise<boolean> {
  try {
    const res = await fetch('/api/health', {
      cache: 'no-store',
      signal: AbortSignal.timeout(SONDE_DELAI_MS),
    });
    return res.ok || res.status === 429;
  } catch {
    return false;
  }
}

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
  if (stocke === null || stocke.startsWith(VERROU_LIBRE)) return false;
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
  const verrouillageActive = !!idleTimeoutMinutes && idleTimeoutMinutes > 0;
  const verrouStocke = useSyncExternalStore(ecouterVerrou, lireVerrou, () => null);
  // null tant que la session n'est pas lue : un verrou stocke s'applique alors.
  const [sessionId, setSessionId] = useState<string | null>(null);
  const sessionConnue = useRef('');
  useEffect(() => {
    // Restaurant sans verrou : aucune lecture de session, aucun abonnement,
    // jamais de rechargement.
    if (!verrouillageActive) return;
    let monte = true;
    const supabase = createClient();
    const relire = () => {
      supabase.auth
        .getClaims()
        .then(({ data }) => {
          const brut = data?.claims?.session_id;
          const id = typeof brut === 'string' ? brut : '';
          if (!monte) return;
          // Une autre session a pris la place de celle de cette page (deconnexion
          // puis connexion d'un autre compte, dans un autre onglet) : la page et
          // ses donnees ne sont plus les siennes. Rechargement : le serveur
          // revalide les droits, sans jamais ouvrir le verrou sur ces donnees.
          if (sessionConnue.current && id && id !== sessionConnue.current) {
            window.location.reload();
            return;
          }
          if (id) {
            sessionConnue.current = id;
            const stocke = lireVerrou();
            if (stocke !== null && !verrouActif(stocke, id) && stocke !== VERROU_LIBRE + id) {
              ecrireVerrou(VERROU_LIBRE + id);
            }
          }
          setSessionId(id);
        })
        .catch(() => {
          if (monte) setSessionId('');
        });
    };
    relire();
    // Connexion, deconnexion ou session changee dans un autre onglet : relue,
    // pour ne jamais verrouiller ni juger avec un identifiant perime.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((evenement) => {
      if (evenement === 'SIGNED_OUT') {
        window.location.reload();
        return;
      }
      relire();
    });
    return () => {
      monte = false;
      subscription.unsubscribe();
    };
  }, [verrouillageActive]);
  const verrouCourant = verrouActif(verrouStocke, sessionId);
  // Une page verrouillee ne s'ouvre que par le mot de passe (valeur effacee).
  // Si la valeur change pour une autre (deconnexion ailleurs, autre session,
  // session lue en retard), elle reste couverte et se recharge : le serveur
  // revalide les droits. Etat ajuste pendant le rendu (motif React documente).
  // Pas avant la lecture de la session, sinon un ancien verrou d'une autre
  // session rechargerait la page en boucle au lieu de s'effacer.
  const [aEteVerrouille, setAEteVerrouille] = useState(false);
  if (verrouillageActive && verrouCourant && sessionId !== null && !aEteVerrouille) {
    setAEteVerrouille(true);
  }
  const verrouEtranger = verrouStocke !== null && !verrouCourant;
  const doitRecharger = verrouillageActive && aEteVerrouille && verrouEtranger;
  useEffect(() => {
    if (doitRecharger) window.location.reload();
  }, [doitRecharger]);
  const isLocked = verrouillageActive && (verrouCourant || doitRecharger);

  const handleLock = useCallback(() => ecrireVerrou(sessionId || VERROU_SANS_SESSION), [sessionId]);
  const handleUnlock = useCallback(() => ecrireVerrou(null), []);
  const handleSignedOut = useCallback(() => ecrireVerrou(VERROU_DECONNECTE), []);

  // Mode mot de passe : le deverrouillage passe par le serveur. Sans serveur
  // joignable, un verrou rendrait la caisse inutilisable alors qu'elle sait
  // vendre sans reseau ; il attend. navigator.onLine ne suffit pas (wifi
  // allume, ligne coupee) : on sonde /api/health, au plus une fois par 30 s.
  // Un verrou deja pose reste pose.
  const sonde = useRef<{ joignableA: number; essaiA: number; enCours: boolean }>({
    joignableA: 0,
    essaiA: 0,
    enCours: false,
  });
  const peutVerrouiller = useCallback(() => {
    if (screenLockMode !== 'password') return true;
    if (!navigator.onLine) return false;
    const etat = sonde.current;
    const maintenant = Date.now();
    if (maintenant - etat.joignableA < SONDE_VALIDE_MS) return true;
    if (!etat.enCours && maintenant - etat.essaiA >= SONDE_INTERVALLE_MS) {
      etat.enCours = true;
      etat.essaiA = maintenant;
      void serveurJoignable().then((ok) => {
        etat.enCours = false;
        if (ok) etat.joignableA = Date.now();
      });
    }
    return false;
  }, [screenLockMode]);

  const { isWarning, remainingSeconds } = useIdleTimeout({
    timeoutMinutes: idleTimeoutMinutes,
    onLock: handleLock,
    warningSeconds: 60,
    paused: isLocked,
    canLock: peutVerrouiller,
  });

  return (
    <>
      <ScreenLock
        mode={screenLockMode}
        isLocked={isLocked}
        onUnlock={handleUnlock}
        onSignedOut={handleSignedOut}
        tenantName={tenantName}
        isWarning={isWarning}
        remainingSeconds={remainingSeconds}
      />
      {children}
    </>
  );
}
