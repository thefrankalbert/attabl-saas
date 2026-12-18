import { useCallback, useEffect, useSyncExternalStore } from 'react';

// Le fil d'Ariane ne voit que l'URL: la page lui donne le nom metier d'un
// identifiant (numero de commande a la place de son UUID).
const labels = new Map<string, string>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSetBreadcrumbLabel(segment: string, label: string): void {
  useEffect(() => {
    labels.set(segment, label);
    emit();
    return () => {
      labels.delete(segment);
      emit();
    };
  }, [segment, label]);
}

export function useBreadcrumbLabels(): (segment: string) => string | undefined {
  const version = useSyncExternalStore(
    subscribe,
    () => Array.from(labels, ([k, v]) => `${k}=${v}`).join('|'),
    () => '',
  );
  // eslint n'a pas a connaitre la Map: `version` change quand elle change.
  return useCallback((segment: string) => (version ? labels.get(segment) : undefined), [version]);
}
