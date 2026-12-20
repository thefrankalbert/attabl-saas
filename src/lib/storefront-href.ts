'use client';

import { createContext, useCallback, useContext, useSyncExternalStore } from 'react';
import { noopSubscribe } from '@/lib/utils/noop-subscribe';

/** True inside the onboarding phone preview: its links point to a fake tenant and must never prefetch. */
export const StorefrontPreviewContext = createContext(false);

/**
 * Lien d'une page de la vitrine. L'adresse visible decide: sous `/sites/<slug>`
 * (domaine principal) le lien garde ce prefixe, sinon on est sur l'hote du
 * restaurant et le lien est court, sans passer par la redirection du proxy.
 * `path` vaut '' pour l'accueil, ou commence par '/'.
 */
export function storefrontHref(slug: string, path: string, pathname: string): string {
  // Sans slug, aucun prefixe valable: on ne devine pas d'apres l'adresse (jamais de `/sites//`).
  if (!slug) return path || '/';
  const prefix = `/sites/${slug}`;
  const onSitePrefix = pathname === prefix || pathname.startsWith(`${prefix}/`);
  return onSitePrefix ? `${prefix}${path}` : path || '/';
}

/**
 * Cote serveur et a l'hydratation: forme longue (valable partout). Dans
 * l'apercu de l'inscription aussi: restaurant fictif, liens inertes.
 */
export function useStorefrontHref(tenantSlug: string | null): (path?: string) => string {
  const slug = tenantSlug ?? '';
  const preview = useContext(StorefrontPreviewContext);
  const short = useSyncExternalStore(
    noopSubscribe,
    () => !preview && !!slug && storefrontHref(slug, '', window.location.pathname) === '/',
    () => false,
  );
  return useCallback(
    (path = '') => (short || !slug ? path || '/' : `/sites/${slug}${path}`),
    [short, slug],
  );
}
