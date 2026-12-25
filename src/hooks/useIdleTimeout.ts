'use client';

import { useState, useEffect, useCallback, useRef } from 'react';

// Derniere activite partagee entre les onglets de l'appareil : sans elle, un
// onglet oublie en arriere-plan verrouillait l'onglet ou l'on travaille.
const CLE_ACTIVITE = 'attabl-derniere-activite';
const ECRITURE_MIN_MS = 5000;

function lireActivitePartagee(): number {
  try {
    const instant = Number(localStorage.getItem(CLE_ACTIVITE)) || 0;
    // Une date dans le futur (horloge corrigee) bloquerait le verrou : ignoree.
    return instant > Date.now() ? 0 : instant;
  } catch {
    return 0;
  }
}

function ecrireActivitePartagee(instant: number): void {
  try {
    localStorage.setItem(CLE_ACTIVITE, String(instant));
  } catch {
    // Stockage refuse : chaque onglet compte pour lui seul, comme avant.
  }
}

interface UseIdleTimeoutOptions {
  timeoutMinutes: number | null;
  onLock: () => void;
  warningSeconds?: number;
  /** Ecran verrouille : le minuteur attend, puis repart a zero au deverrouillage. */
  paused?: boolean;
  /**
   * Faux tant que le verrou ne doit pas etre pose (ex. hors ligne en mode mot de
   * passe : le deverrouillage passe par le reseau). Le delai depasse, le verrou
   * est pose a la premiere seconde ou il redevient possible.
   */
  canLock?: () => boolean;
}

export function useIdleTimeout({
  timeoutMinutes,
  onLock,
  warningSeconds = 60,
  paused = false,
  canLock,
}: UseIdleTimeoutOptions) {
  const [isWarning, setIsWarning] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const lastActivityRef = useRef<number>(0);
  const onLockRef = useRef(onLock);
  const pausedRef = useRef(paused);
  const canLockRef = useRef(canLock);
  useEffect(() => {
    canLockRef.current = canLock;
  }, [canLock]);

  // Keep onLock ref in sync without re-creating effects
  useEffect(() => {
    onLockRef.current = onLock;
  }, [onLock]);

  // Au deverrouillage, le delai repart de zero : le verrou se rearme a chaque
  // fois, et non une seule fois par chargement de page.
  useEffect(() => {
    pausedRef.current = paused;
    if (!paused) lastActivityRef.current = Date.now();
  }, [paused]);

  const resetTimer = useCallback(() => {
    lastActivityRef.current = Date.now();
    setIsWarning(false);
    setRemainingSeconds(0);
  }, []);

  useEffect(() => {
    if (!timeoutMinutes || timeoutMinutes <= 0) return;

    // Initialize activity timestamp on mount
    lastActivityRef.current = Date.now();

    const timeoutMs = timeoutMinutes * 60 * 1000;
    const warningMs = warningSeconds * 1000;

    const ACTIVITY_EVENTS = ['mousedown', 'keydown', 'scroll', 'touchstart', 'mousemove'] as const;

    let derniereEcriture = 0;
    const handleActivity = () => {
      const maintenant = Date.now();
      lastActivityRef.current = maintenant;
      if (maintenant - derniereEcriture >= ECRITURE_MIN_MS) {
        derniereEcriture = maintenant;
        ecrireActivitePartagee(maintenant);
      }
      setIsWarning(false);
      setRemainingSeconds(0);
    };

    ACTIVITY_EVENTS.forEach((event) => {
      document.addEventListener(event, handleActivity, { passive: true });
    });

    const intervalId = setInterval(() => {
      if (pausedRef.current) return;
      const derniere = Math.max(lastActivityRef.current, lireActivitePartagee());
      const elapsed = Date.now() - derniere;
      const remaining = timeoutMs - elapsed;

      if (remaining <= 0) {
        if (canLockRef.current && !canLockRef.current()) {
          setIsWarning(false);
          setRemainingSeconds(0);
          return;
        }
        pausedRef.current = true;
        setIsWarning(false);
        setRemainingSeconds(0);
        onLockRef.current();
        return;
      }

      if (remaining <= warningMs) {
        setIsWarning(true);
        setRemainingSeconds(Math.ceil(remaining / 1000));
      }
    }, 1000);

    return () => {
      clearInterval(intervalId);
      ACTIVITY_EVENTS.forEach((event) => {
        document.removeEventListener(event, handleActivity);
      });
    };
  }, [timeoutMinutes, warningSeconds]);

  return { isWarning, remainingSeconds, resetTimer };
}
