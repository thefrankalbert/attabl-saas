'use client';

import { useSyncExternalStore } from 'react';

const KEY = 'attabl:in-app';
const ATTRIBUTE = 'data-in-app';

/**
 * Site ouvert depuis l'app iOS (?source=app, regle Apple 3.1.3(f)). Le mode est memorise
 * pour la session: la navigation suivante perd le parametre mais reste en mode app.
 */
export function detectInApp(): boolean {
  if (typeof window === 'undefined') return false;
  const fromUrl = new URLSearchParams(window.location.search).get('source') === 'app';
  try {
    if (fromUrl) window.sessionStorage.setItem(KEY, '1');
    return fromUrl || window.sessionStorage.getItem(KEY) === '1';
  } catch {
    return fromUrl;
  }
}

export function applyInApp(): boolean {
  const inApp = detectInApp();
  if (inApp) document.documentElement.setAttribute(ATTRIBUTE, '');
  return inApp;
}

const noop = () => () => {};

export function useInApp(): boolean {
  return useSyncExternalStore(noop, applyInApp, () => false);
}
