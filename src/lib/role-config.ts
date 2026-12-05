import type { Poste } from '@/types/permission.types';

export type RoleConfigEntry = {
  label: string;
};

/**
 * Libelle des 11 postes.
 * Pass `t` from `useTranslations('users')`.
 */
export function buildRoleConfig(t: (key: string) => string): Record<Poste, RoleConfigEntry> {
  return {
    owner: { label: t('roleOwner') },
    manager: { label: t('roleManager') },
    chef: { label: t('roleChef') },
    cashier: { label: t('roleCashier') },
    bartender: { label: t('roleBartender') },
    reception: { label: t('roleReception') },
    waiter: { label: t('roleWaiter') },
    cook: { label: t('roleCook') },
    crew: { label: t('roleCrew') },
    sales: { label: t('roleSales') },
    production: { label: t('roleProduction') },
  };
}

/** Repli pour un poste inconnu ou un membre sans poste. */
function buildDefaultRoleConfig(t: (key: string) => string): RoleConfigEntry {
  return { label: t('roleDefaultLabel') };
}

/** Config d'un poste, avec repli. */
function getRoleConfig(poste: string, t: (key: string) => string): RoleConfigEntry {
  const config = buildRoleConfig(t);
  return config[poste as Poste] ?? buildDefaultRoleConfig(t);
}

/**
 * Une pastille par poste (cumul). Un membre sans poste recoit la pastille de
 * repli, pour ne jamais afficher une ligne vide.
 */
export function getPostesConfig(
  postes: readonly string[] | null | undefined,
  t: (key: string) => string,
): RoleConfigEntry[] {
  if (!postes || postes.length === 0) return [buildDefaultRoleConfig(t)];
  return postes.map((poste) => getRoleConfig(poste, t));
}
