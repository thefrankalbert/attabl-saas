'use client';

import { Suspense, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';

/**
 * Ouverte depuis l'app Atfood (?source=app): pas de lien vers les tarifs ni l'inscription
 * (regle Apple 3.1.3(f)), meme mecanisme que /login. Les pages marketing sont statiques:
 * le rendu serveur garde les liens (visiteurs normaux), le client les retire si source=app.
 * `inApp` remplace le contenu masque (ex. le mot sans le lien dans une phrase).
 */
function Gate({ children, inApp }: { children: ReactNode; inApp: ReactNode }) {
  return useSearchParams().get('source') === 'app' ? inApp : children;
}

export function HideInApp({ children, inApp = null }: { children: ReactNode; inApp?: ReactNode }) {
  return (
    <Suspense fallback={children}>
      <Gate inApp={inApp}>{children}</Gate>
    </Suspense>
  );
}
