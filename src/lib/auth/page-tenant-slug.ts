import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { TENANT_SLUG_HEADER } from './tenant-header';

/**
 * Le restaurant d'une page `/sites/[site]/...`, depuis UNE seule source.
 *
 * Contre-audit securite 2026-12-04 (C4). Les pages lisaient
 * `headers().get('x-tenant-slug') || site`: le droit etait verifie sur `site`
 * (requireAdminMember(site)) mais les donnees lues, et les jetons signes
 * (QR de table), l'etaient pour l'en-tete. Les deux valent normalement la meme
 * chose (le proxy pose l'en-tete a partir du sous-domaine, du chemin
 * `/sites/<slug>/` ou du domaine personnalise, puis reecrit vers ce meme slug).
 * S'ils different, la requete est incoherente: refus (page introuvable), jamais
 * un choix silencieux de l'un ou de l'autre.
 */
export async function resolvePageTenantSlug(site: string): Promise<string> {
  const fromProxy = (await headers()).get(TENANT_SLUG_HEADER);
  if (fromProxy && fromProxy !== site) notFound();
  return site;
}
