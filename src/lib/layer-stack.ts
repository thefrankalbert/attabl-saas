/**
 * Registre des couches ouvertes (feuilles, recherche, modaux) et de leurs
 * entrees d'historique. Une couche ouverte par un geste ajoute une entree
 * (`pushState` sans URL) : le retour systeme (Android) ou le glissement retour
 * (iOS Safari) la ferme au lieu de quitter la page.
 *
 * Logique pure, sans acces a `window`: le port d'historique est injecte.
 *
 * Invariants:
 * - une couche n'est retiree de la pile que par le sommet (popstate, fermeture
 *   par l'interface, closeAndNavigate); une couche fermee sous une autre reste
 *   "fantome" jusqu'a ce que le retour la depasse;
 * - un `back()` en vol est une promesse: tout `push` suivant attend son popstate;
 * - arriver sur une entree de couche sans couche ouverte = entree fantome, on
 *   la saute avec un nouveau `back()`.
 */

export interface LayerHistoryPort {
  push(depth: number): void;
  back(): void;
}

interface LayerEntry {
  id: string;
  onClose: () => void;
  /** Une entree d'historique existe pour cette couche. */
  hasEntry: boolean;
  /** La couche n'est plus ouverte, son entree d'historique reste a depasser. */
  ghost: boolean;
}

export type CloseAndNavigateMode = 'replace' | 'push';

export function createLayerStack(port: LayerHistoryPort) {
  let entries: LayerEntry[] = [];
  let pendingBack = 0;
  const queued: Array<{ id: string; run: () => void }> = [];

  const historyCount = () => entries.filter((e) => e.hasEntry).length;

  function back() {
    pendingBack += 1;
    port.back();
  }

  function pushFor(entry: LayerEntry) {
    entry.hasEntry = true;
    port.push(historyCount());
  }

  function isTop(entry: LayerEntry) {
    const withEntry = entries.filter((e) => e.hasEntry);
    return withEntry[withEntry.length - 1] === entry;
  }

  function dropQueued(id: string) {
    const i = queued.findIndex((q) => q.id === id);
    if (i >= 0) queued.splice(i, 1);
  }

  function open(id: string, onClose: () => void, pushOnOpen = true) {
    const entry: LayerEntry = { id, onClose, hasEntry: false, ghost: false };
    entries.push(entry);
    if (!pushOnOpen) return;
    if (pendingBack > 0) queued.push({ id, run: () => pushFor(entry) });
    else pushFor(entry);
  }

  /** Fermeture par l'interface (Echap, voile, minuterie, bouton). */
  function release(id: string) {
    const entry = entries.find((e) => e.id === id && !e.ghost);
    if (!entry) return;
    dropQueued(id);
    if (!entry.hasEntry) {
      entries = entries.filter((e) => e !== entry);
      return;
    }
    if (isTop(entry)) {
      entries = entries.filter((e) => e !== entry);
      back();
    } else {
      entry.ghost = true;
    }
  }

  /** Demontage de la couche (navigation hors de la page): garder l'entree, ne jamais `back()`. */
  function abandon(id: string) {
    const entry = entries.find((e) => e.id === id && !e.ghost);
    if (!entry) return;
    dropQueued(id);
    if (entry.hasEntry) entry.ghost = true;
    else entries = entries.filter((e) => e !== entry);
  }

  /**
   * Ferme la couche puis navigue. Si son entree est au sommet, la navigation la
   * REMPLACE (retour = ecran d'origine, comme sur une app native) et aucun
   * `back()` n'est emis. Sinon: simple `push`.
   */
  function closeAndNavigate(id: string): CloseAndNavigateMode {
    const entry = entries.find((e) => e.id === id && !e.ghost);
    if (!entry) return 'push';
    dropQueued(id);
    if (entry.hasEntry && isTop(entry) && pendingBack === 0) {
      entries = entries.filter((e) => e !== entry);
      return 'replace';
    }
    abandon(id);
    return 'push';
  }

  /** `depth` = `history.state.__layer` de l'entree atteinte (0 si absent). */
  function popstate(depth: number) {
    if (pendingBack > 0) pendingBack -= 1;

    // Couches plus profondes que l'entree atteinte: la plus haute d'abord.
    const above = entries.filter((e, i) => e.hasEntry && depthOf(i) > depth).reverse();
    for (const e of above) {
      entries = entries.filter((x) => x !== e);
      if (!e.ghost) e.onClose();
    }

    if (pendingBack === 0) {
      while (queued.length > 0) queued.shift()!.run();
    }

    // Entree atteinte sans couche ouverte: fantome, on la saute.
    if (depth > 0 && pendingBack === 0 && queued.length === 0) {
      const landed = entries.filter((e) => e.hasEntry)[depth - 1];
      if (!landed || landed.ghost) back();
    }
  }

  function depthOf(index: number) {
    return entries.slice(0, index + 1).filter((e) => e.hasEntry).length;
  }

  return {
    open,
    release,
    abandon,
    closeAndNavigate,
    popstate,
    /** Nombre de couches reellement ouvertes. */
    openCount: () => entries.filter((e) => !e.ghost).length,
  };
}

export type LayerStack = ReturnType<typeof createLayerStack>;
