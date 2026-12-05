'use client';

import { useEffect } from 'react';

/**
 * Efface le cookie d'invitation par lien a l'ouverture de l'inscription (lot 4,
 * conception A.3 point 6). Le cookie est httpOnly : seul le serveur peut le
 * retirer, d'ou l'appel. Sans lui, une personne qui a ouvert un lien
 * d'invitation puis decide de creer SON restaurant avec Google serait envoyee
 * vers l'ecran d'invitation. Rien n'est rendu.
 */
export function ClearInviteIntent(): null {
  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/invitations/intent', { method: 'DELETE', signal: controller.signal }).catch(
      () => undefined,
    );
    return () => controller.abort();
  }, []);
  return null;
}
