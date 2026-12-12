import type { Metadata } from 'next';
import '../../../styles/auth-theme.css';

export const metadata: Metadata = {
  title: 'Vérification - ATTABL',
  robots: { index: false, follow: false },
};

/**
 * Page autonome plein ecran (regle 12): seul ce conteneur defile. Les messages
 * viennent de app/auth/layout.
 */
export default function MobileCaptchaLayout({ children }: { children: React.ReactNode }) {
  return <div className="h-full overflow-y-auto">{children}</div>;
}
