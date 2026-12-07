'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { SecurityCheck } from '@/components/auth/SecurityCheck';
import {
  hasNativeCaptchaChannel,
  sendCaptchaTokenToApp,
} from '@/components/auth/mobile-captcha-bridge';

/**
 * Cle de type "Invisible" quand elle existe (son secret est celui de Supabase), sinon la cle du site.
 * Lectures litterales: Next ne remplace que `process.env.NEXT_PUBLIC_X` ecrit tel quel.
 */
function turnstileSiteKey(): string {
  return (
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY_INVISIBLE ||
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ||
    ''
  );
}

/**
 * Page ouverte par l'application ATFoods dans une WKWebView: elle obtient un
 * jeton Turnstile et le remet a l'application. Aucune route serveur: la page ne
 * fait que rendre le widget, le jeton est verifie par Supabase a la connexion.
 */
export function MobileCaptcha() {
  const t = useTranslations('auth.mobileCaptcha');
  const [token, setToken] = useState('');
  // Faux au rendu serveur et au premier rendu client: pas de decalage d'hydratation.
  const [native, setNative] = useState(false);

  useEffect(() => setNative(hasNativeCaptchaChannel()), []);
  useEffect(() => {
    if (token) sendCaptchaTokenToApp(token);
  }, [token]);

  return (
    <div
      style={{ backgroundColor: 'var(--bg)' }}
      className="auth-shell flex min-h-full w-full items-start justify-center overflow-x-clip px-5 py-6 [@media(min-height:820px)]:py-12"
    >
      <main className="w-full min-w-0 max-w-sm rounded-[28px] border border-[var(--border)] bg-[var(--card)] p-7 text-center">
        <h1 className="text-[20px] font-semibold text-[var(--heading)]">{t('title')}</h1>
        <p className="mt-2 mb-6 text-[14px] leading-snug text-[var(--muted)]">
          {native ? (token ? t('done') : t('body')) : t('noApp')}
        </p>
        {native && <SecurityCheck siteKey={turnstileSiteKey()} token={token} onToken={setToken} />}
      </main>
    </div>
  );
}
