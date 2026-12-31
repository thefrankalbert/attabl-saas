'use client';

import type { ReactNode } from 'react';
import { redirect, usePathname } from 'next/navigation';
import { getMainAppPath } from '@/lib/app-url';

/**
 * Atteignable sans finir: on y paie (liens des rappels de fin d'essai), et le
 * menu du compte y permet de supprimer son compte.
 */
const SUBSCRIPTION_PAGE = /\/admin\/subscription(\/|$)/;

/**
 * Le proprietaire d'un restaurant inacheve finit SON installation avant d'entrer
 * dans l'espace. Cote client pour lire l'adresse: le layout ne la connait pas, et
 * ne se rejoue pas quand on quitte la page d'abonnement par le menu. Au premier
 * chargement, `redirect` part du serveur: rien ne s'affiche.
 *
 * `tenantSlug` nul: rien a finir.
 */
export function OnboardingGate({
  tenantSlug,
  children,
}: {
  tenantSlug: string | null;
  children: ReactNode;
}): ReactNode {
  const pathname = usePathname();
  if (tenantSlug && !SUBSCRIPTION_PAGE.test(pathname ?? '')) {
    redirect(getMainAppPath(`/onboarding?site=${encodeURIComponent(tenantSlug)}`));
  }
  return children;
}
