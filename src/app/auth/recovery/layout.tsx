import type { Metadata } from 'next';
import '../../../styles/auth-theme.css';

export const metadata: Metadata = {
  title: 'Nouveau mot de passe - ATTABL',
  robots: { index: false, follow: false },
  // `same-origin` et non `no-referrer`: avec `no-referrer`, le navigateur
  // envoie `Origin: null` sur le POST du formulaire, que verifyOrigin refuse
  // (403 constate au banc local le 2026-12-14). Le jeton de l'adresse ne part
  // toujours vers aucun site tiers.
  referrer: 'same-origin',
};

export default function RecoveryLinkLayout({ children }: { children: React.ReactNode }) {
  return <div className="h-full overflow-y-auto">{children}</div>;
}
