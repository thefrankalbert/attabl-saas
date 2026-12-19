import type { Metadata } from 'next';
import '../../../styles/auth-theme.css';

export const metadata: Metadata = {
  title: "Changement d'adresse - ATTABL",
  robots: { index: false, follow: false },
  // `same-origin` et non `no-referrer`: avec `no-referrer` le navigateur envoie
  // `Origin: null` sur le POST du formulaire vers /auth/confirm, que verifyOrigin
  // refuse en 403 (audit securite du 2026-12-13). Le jeton de l'adresse ne part
  // toujours vers aucun site tiers.
  referrer: 'same-origin',
};

export default function ConfirmEmailChangeLayout({ children }: { children: React.ReactNode }) {
  return <div className="h-full overflow-y-auto">{children}</div>;
}
