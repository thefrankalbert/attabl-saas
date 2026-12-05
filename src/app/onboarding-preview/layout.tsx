import { NextIntlClientProvider } from 'next-intl';
// Toutes les classes de l'application (la feuille racine ne porte que celles du site public).
import '@/styles/app.css';

export default function OnboardingPreviewLayout({ children }: { children: React.ReactNode }) {
  return <NextIntlClientProvider>{children}</NextIntlClientProvider>;
}
