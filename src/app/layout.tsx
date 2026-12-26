import type { Metadata, Viewport } from 'next';
import {
  geistSans,
  geistMono,
  dmSerifDisplay,
  instrumentSerif,
  inter,
  poppins,
  montserrat,
  playfairDisplay,
  raleway,
  nunito,
  roboto,
  lato,
  openSans,
  sourceSans3,
  sora,
} from './fonts';
import './globals.css';
import '@/styles/keyboard-viewport.css';
import { Suspense } from 'react';
import { ThemeProvider } from '@/components/ThemeProvider';
import { AppToaster } from '@/components/shared/AppToaster';
import ScrollRestoration from '@/components/shared/ScrollRestoration';
import { AgentationOverlay } from '@/components/shared/AgentationOverlay';
import { IncompletePageNotice } from '@/components/shared/IncompletePageNotice';
import { BOOT_GUARD_SCRIPT } from '@/lib/utils/boot-guard';
import { RegisterSW } from '@/components/shared/RegisterSW';
import { Audience } from '@/components/shared/Audience';
import { KeyboardViewportSync } from '@/components/shared/KeyboardViewportSync';
import { cn } from '@/lib/utils';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages } from 'next-intl/server';
import { headers } from 'next/headers';
import { pickMessages, ROOT_CLIENT_NAMESPACES } from '@/i18n/client-messages';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // Barre du navigateur sur telephone: neutre, comme le fond de page.
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0b0b0b' },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL('https://attabl.com'),
  applicationName: 'ATTABL',
  title: 'ATTABL - Menu digital & gestion pour la restauration',
  description:
    "Caisse, commandes, menu QR et stock pour les restaurants, hôtels et fast-foods d'Afrique francophone. Tout se suit en temps réel.",
  manifest: '/manifest.json',
  // Lets iOS Safari (which ignores most of the web manifest) install ATTABL as a
  // full-screen home-screen app - key for the offline tablet use case.
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'ATTABL',
  },
  formatDetection: {
    telephone: false,
  },
  // Prevent Chrome/Edge auto-translate from mangling the UI (the app handles
  // i18n internally via next-intl, browser translation produces garbage like
  // "Accueil" → "Maison", "Panier" → "Chariot").
  other: {
    google: 'notranslate',
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();
  const messages = await getMessages();
  // CSP nonce injected per-request by the middleware (src/proxy.ts: x-csp-nonce).
  // Passed to next-themes so its no-flash inline script carries the nonce and is
  // not blocked by the strict script-src CSP.
  const nonce = (await headers()).get('x-csp-nonce') ?? undefined;

  return (
    <html lang={locale} translate="no" suppressHydrationWarning>
      <head>
        {/* React ecrit les feuilles de style avant : un script classique les attendrait
            et manquerait les premiers echecs. `module` + `async` ne les attend pas. */}
        <script
          type="module"
          async
          nonce={nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: BOOT_GUARD_SCRIPT }}
        />
      </head>
      <body
        className={cn(
          geistSans.variable,
          geistMono.variable,
          dmSerifDisplay.variable,
          instrumentSerif.variable,
          inter.variable,
          poppins.variable,
          montserrat.variable,
          playfairDisplay.variable,
          raleway.variable,
          nunito.variable,
          roboto.variable,
          lato.variable,
          openSans.variable,
          sourceSans3.variable,
          sora.variable,
          'antialiased font-sans',
        )}
        suppressHydrationWarning
      >
        <IncompletePageNotice />
        {/* Only what the root's own client components read: each area's layout
            provides its messages (see src/i18n/client-messages.ts). */}
        <NextIntlClientProvider messages={pickMessages(messages, ROOT_CLIENT_NAMESPACES)}>
          <ThemeProvider
            attribute="class"
            defaultTheme="system"
            enableSystem
            disableTransitionOnChange
            nonce={nonce}
          >
            <Suspense fallback={null}>
              <ScrollRestoration />
            </Suspense>
            {children}
            <AppToaster />
            <KeyboardViewportSync />
            <RegisterSW />
            <AgentationOverlay />
            <Audience />
          </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
