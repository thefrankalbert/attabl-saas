import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import { AUTH_CLIENT_NAMESPACES, pickMessages } from '@/i18n/client-messages';
import '../../styles/auth-theme.css';

export const metadata: Metadata = {
  title: 'Vérification - ATTABL',
  robots: { index: false, follow: false },
};

export default async function MobileCaptchaLayout({ children }: { children: React.ReactNode }) {
  const messages = pickMessages(await getMessages(), AUTH_CLIENT_NAMESPACES);
  return (
    <NextIntlClientProvider messages={messages}>
      <div className="h-full overflow-y-auto">{children}</div>
    </NextIntlClientProvider>
  );
}
