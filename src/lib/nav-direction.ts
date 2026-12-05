/**
 * Sens de la prochaine transition d'ecran de l'espace client.
 *
 * Le geste qui lance une navigation (toucher un lien, le bouton retour de la
 * barre, le retour systeme) depose un sens ; la transition d'ecran qui suit le
 * consomme une seule fois. Un sens trop ancien ne s'applique plus: un toucher
 * qui n'a mene nulle part (ouvrir une fiche) ne doit pas faire glisser la
 * prochaine mise a jour de la page.
 */
export type NavDirection = 'forward' | 'back' | 'tab' | 'none';

/** Au-dela, le geste n'est plus relie a la transition (envoi de commande lent compris). */
export const NAV_DIRECTION_TTL_MS = 3000;

/** Un sens explicite (bouton retour) ne doit pas etre ecrase par le popstate qui suit. */
const EXPLICIT_WINDOW_MS = 400;

interface Pending {
  dir: NavDirection;
  at: number;
  explicit: boolean;
}

export interface NavDirectionStore {
  mark: (dir: NavDirection, explicit?: boolean, now?: number) => void;
  /** Retour systeme: ne remplace pas un sens explicite tout juste depose. */
  markFromPopstate: (dir: NavDirection, now?: number) => void;
  consume: (now?: number) => NavDirection;
}

export function createNavDirectionStore(): NavDirectionStore {
  let pending: Pending | null = null;
  return {
    mark(dir, explicit = false, now = Date.now()) {
      pending = { dir, at: now, explicit };
    },
    markFromPopstate(dir, now = Date.now()) {
      if (pending?.explicit && now - pending.at < EXPLICIT_WINDOW_MS) return;
      pending = { dir, at: now, explicit: false };
    },
    consume(now = Date.now()) {
      const p = pending;
      pending = null;
      if (!p || now - p.at > NAV_DIRECTION_TTL_MS) return 'none';
      return p.dir;
    },
  };
}

/** Instance unique cote navigateur (la coque et ses boutons la partagent). */
export const navDirection = createNavDirectionStore();

export function isNavDirection(value: string | null | undefined): value is NavDirection {
  return value === 'forward' || value === 'back' || value === 'tab' || value === 'none';
}
