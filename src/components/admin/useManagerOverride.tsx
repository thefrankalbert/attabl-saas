'use client';

import { useCallback, useRef, useState, type ReactNode } from 'react';
import {
  ManagerCodeDialog,
  type ManagerOverrideTarget,
} from '@/components/admin/ManagerCodeDialog';

/**
 * Demande la validation d'un responsable avant un geste borne (lot 3).
 *
 * `askOverride(target)` ouvre le dialogue du code et rend l'identifiant
 * d'autorisation (2 minutes, usage unique), ou `null` si l'employe renonce. Le
 * composant appelant passe ensuite cet identifiant a son action serveur.
 * `overrideDialog` est a placer une fois dans le rendu. Range avec les
 * composants de l'admin (et non dans `src/hooks`) : il rend un dialogue de
 * l'admin, que la feuille de style du site public ne doit pas atteindre.
 */
export function useManagerOverride(tenantId: string): {
  askOverride: (target: ManagerOverrideTarget) => Promise<string | null>;
  overrideDialog: ReactNode;
} {
  const [target, setTarget] = useState<ManagerOverrideTarget | null>(null);
  const resolver = useRef<((id: string | null) => void) | null>(null);

  const settle = useCallback((id: string | null) => {
    resolver.current?.(id);
    resolver.current = null;
    setTarget(null);
  }, []);

  const askOverride = useCallback((next: ManagerOverrideTarget) => {
    // Une demande en cours est abandonnee : une seule a la fois.
    resolver.current?.(null);
    return new Promise<string | null>((resolve) => {
      resolver.current = resolve;
      setTarget(next);
    });
  }, []);

  const overrideDialog = (
    <ManagerCodeDialog
      tenantId={tenantId}
      target={target}
      onAuthorized={(id) => settle(id)}
      onCancel={() => settle(null)}
    />
  );

  return { askOverride, overrideDialog };
}
