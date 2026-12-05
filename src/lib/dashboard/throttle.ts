/**
 * Limite une action a une execution toutes les `waitMs`: la premiere appelle
 * tout de suite (front montant), les suivantes dans la fenetre ne programment
 * qu'UN appel en fin de fenetre (front descendant). Contrairement a un anti-rebond
 * qui repart a zero a chaque evenement, une rafale continue ne repousse jamais
 * l'execution. `cancel` annule l'appel en attente (demontage).
 */
export function throttleLeadingTrailing(action: () => void, waitMs: number) {
  let lastRun = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const run = () => {
    lastRun = Date.now();
    action();
  };

  const call = () => {
    const remaining = waitMs - (Date.now() - lastRun);
    if (remaining <= 0) {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      run();
      return;
    }
    if (timer === null) {
      timer = setTimeout(() => {
        timer = null;
        run();
      }, remaining);
    }
  };

  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  return { call, cancel };
}
