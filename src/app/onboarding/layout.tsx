import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { redirect } from 'next/navigation';
import { enforcePasswordStepDone } from '@/lib/auth/mfa-guard';
import { createClient } from '@/lib/supabase/server';
import { loadSessionMemberships } from '@/lib/auth/session-destination';
import { onboardingGateDestination } from '@/lib/auth/post-login-destination';
// Toutes les classes de l'application (la feuille racine ne porte que celles du site public).
import '@/styles/app.css';
import { UpdateAvailableBanner } from '@/components/admin/UpdateAvailableBanner';
import { APP_VERSION } from '@/lib/app-version';

export const metadata: Metadata = {
  title: 'Créer votre établissement - ATTABL',
  robots: { index: false, follow: false },
};

/**
 * The onboarding is shown ONCE per establishment.
 *
 * Nothing used to stop a finished owner from reaching /onboarding again: the
 * browser "back" button right after "Lancer" did it. The screen reopened on
 * the QR step, prefilled, and relaunching re-created a dining room with its
 * tables. Here, a user with no unfinished establishment is sent where a login
 * would send them.
 *
 * A specific finished establishment requested with `?site=` is handled by the
 * client (the state API reports `completed`), since a layout cannot read the
 * search params.
 */
export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // The proxy already sends anonymous visitors to /login; this is the fallback.
  if (!user) redirect('/login');
  enforcePasswordStepDone(user);

  const memberships = await loadSessionMemberships(supabase, user.id);

  // Lookup failure: render, never redirect on a guess. The page's own API calls
  // re-check everything server-side.
  if (memberships) {
    const destination = onboardingGateDestination(memberships);
    if (destination) redirect(destination);
  }

  // The root layout only sends its own messages: the onboarding keeps the full
  // catalog (see src/i18n/client-messages.ts).
  return (
    <NextIntlClientProvider>
      {children}
      {/* Un onglet ouvert avant une mise en ligne montrait l'ancien ecran sans
          le dire. Au-dessus de la barre de navigation du bas. */}
      <div className="fixed bottom-24 right-4 z-50 w-60 rounded-lg bg-card empty:hidden">
        <UpdateAvailableBanner currentVersion={APP_VERSION} />
      </div>
    </NextIntlClientProvider>
  );
}
