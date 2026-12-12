/**
 * Preferences d'affichage du shell admin (barre laterale repliee, theme), gardees
 * dans des cookies que le layout serveur lit.
 *
 * Pourquoi un cookie et pas localStorage: le serveur dessine alors directement
 * le bon etat. Lu apres coup dans le navigateur, l'etat changeait 2 a 4 s apres
 * l'affichage (barre repliee sur tablette, theme sombre): toute la page sautait
 * (CLS mesure de 0,25 a 0,96 a 768 px sur les 34 pages du tableau de bord, le
 * 2026-12-06). C'est le mecanisme documente par shadcn/ui pour sa barre laterale.
 */

export const SIDEBAR_COOKIE = 'attabl-sidebar-collapsed';
export const THEME_COOKIE = 'attabl-admin-theme';

/** Anciennes cles localStorage, relues une fois pour ne perdre aucun choix. */
export const LEGACY_SIDEBAR_STORAGE_KEY = 'attabl-sidebar-collapsed';
export const LEGACY_THEME_STORAGE_KEY = 'attabl-admin-theme';

const UN_AN = 60 * 60 * 24 * 365;

/** `true`/`false` si le cookie dit quelque chose, `undefined` sinon. */
export function parseSidebarCollapsed(value: string | undefined): boolean | undefined {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return undefined;
}

/**
 * Valeurs du cookie de theme: `dark`/`light` = choix explicite de
 * l'utilisateur; `system-dark`/`system-light` = preference du systeme relevee a
 * la derniere visite (sans elle, un systeme sombre affichait un eclair clair a
 * chaque chargement). Le navigateur la recontrole a chaque visite.
 */

/** `true` (sombre) / `false` (clair) si le cookie dit quelque chose, `undefined` sinon. */
export function parseDarkTheme(value: string | undefined): boolean | undefined {
  if (value === 'dark' || value === 'system-dark') return true;
  if (value === 'light' || value === 'system-light') return false;
  return undefined;
}

/** Le theme suit-il le systeme (aucun choix explicite memorise) ? */
export function themeFollowsSystem(value: string | undefined): boolean {
  return value !== 'dark' && value !== 'light';
}

/** Ecrit une preference (navigateur seulement). */
export function writeShellPref(name: string, value: string): void {
  try {
    const secure = window.location.protocol === 'https:' ? '; secure' : '';
    document.cookie = `${name}=${value}; path=/; max-age=${UN_AN}; samesite=lax${secure}`;
  } catch {
    // cookies indisponibles: la preference vaut pour cette page seulement
  }
}
