'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import type { TurnstileInstance } from '@marsidev/react-turnstile';
import { motion, AnimatePresence } from 'framer-motion';
import { Eye, EyeOff } from '@/lib/icons';
import { useLocale, useTimeZone, useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SecurityCheck } from '@/components/auth/SecurityCheck';
import { cleControleSupabase } from '@/lib/turnstile-client';
import { prepareLogoutInBrowser } from '@/lib/offline/browser-logout-cleanup';

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';

interface ScreenLockProps {
  mode: 'overlay' | 'password';
  isLocked: boolean;
  onUnlock: () => void;
  /** Deconnexion reussie depuis l'ecran : le verrou ne doit plus viser la connexion suivante. */
  onSignedOut?: () => void;
  tenantName: string;
  isWarning?: boolean;
  remainingSeconds?: number;
}

/** Heure et date courantes, rafraichies chaque seconde tant que l'ecran est verrouille. */
function useClock(active: boolean): Date | null {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(new Date());
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}

/** Majuscule a la premiere lettre seulement: "Mardi 17 novembre", pas "Mardi 17 Novembre". */
function capitalizeFirst(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function ScreenLock({
  mode,
  isLocked,
  onUnlock,
  onSignedOut,
  tenantName,
  isWarning = false,
  remainingSeconds = 0,
}: ScreenLockProps) {
  const t = useTranslations('screenLock');
  const locale = useLocale();
  const timeZone = useTimeZone();
  const now = useClock(isLocked);
  const pathname = usePathname();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [userEmail, setUserEmail] = useState('');
  const [sessionExpired, setSessionExpired] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  // Operations a verifier deja annoncees sur cet ecran verrouille.
  const [lostSeen, setLostSeen] = useState(0);
  // Jeton Turnstile transmis au serveur Auth par la route de deverrouillage.
  // Il ne sert qu'une fois: remis a zero apres chaque reponse.
  const [captchaToken, setCaptchaToken] = useState('');
  const widgetRef = useRef<TurnstileInstance | undefined>(undefined);

  const supabase = createClient();

  // Get current user email on mount
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data.user?.email) setUserEmail(data.user.email);
    });
  }, [supabase.auth]);

  const handleOverlayUnlock = useCallback(() => {
    if (mode === 'overlay' && isLocked) {
      onUnlock();
    }
  }, [mode, isLocked, onUnlock]);

  // Overlay mode: listen for click/keydown to unlock
  useEffect(() => {
    if (!isLocked || mode !== 'overlay') return;

    const handler = () => handleOverlayUnlock();
    document.addEventListener('mousedown', handler);
    document.addEventListener('keydown', handler);

    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('keydown', handler);
    };
  }, [isLocked, mode, handleOverlayUnlock]);

  const handlePasswordUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      // Route serveur: budgets propres au deverrouillage (aucun budget de connexion
      // consomme), et la session en cours (aal2) n'est jamais remplacee,
      // contrairement a un appel direct a Supabase.
      const response = await fetch('/api/screen-unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, captchaToken }),
      });

      if (response.ok) {
        setPassword('');
        setLostSeen(0);
        onUnlock();
      } else {
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
          code?: string;
        };
        if (data.code === 'session_expiree') {
          setSessionExpired(true);
        } else if (data.code === 'captcha_failed') {
          setError(t('captchaRetry'));
        } else if (response.status === 401) {
          setError(t('wrongPassword'));
        } else {
          setError(data.error || t('connectionError'));
        }
        setPassword('');
      }
    } catch {
      setError(t('connectionError'));
    } finally {
      setLoading(false);
      setCaptchaToken('');
      widgetRef.current?.reset();
    }
  };

  // Sortie pour qui ne peut pas taper de mot de passe (connexion Google, oubli) :
  // deconnexion de cet appareil, puis page de connexion. Le verrou garde reste
  // lie a l'ancienne session : la nouvelle connexion n'est pas bloquee.
  // Comme le menu du compte : pas de deconnexion tant que des commandes hors
  // ligne attendent d'etre envoyees (elles seraient perdues).
  // Seule la liste des operations a verifier retient : elle reste sur l'appareil,
  // et elle est cachee par le verrou. Le premier appui le dit, le second sort.
  const handleSignOut = async () => {
    setSigningOut(true);
    setError('');
    try {
      const { blocked, pending, lost } = await prepareLogoutInBrowser({ force: false });
      if (blocked && pending === 0 && lost <= lostSeen) {
        await prepareLogoutInBrowser({ force: true });
      } else if (blocked) {
        setLostSeen(pending === 0 ? lost : 0);
        setError(pending > 0 ? t('signOutBlocked') : t('signOutListLeft', { count: lost }));
        setSigningOut(false);
        return;
      }
    } catch {
      // Nettoyage local impossible : la deconnexion prime (meme choix que le menu).
    }
    try {
      const response = await fetch('/api/auth/signout', { method: 'POST', redirect: 'manual' });
      if (response.type === 'opaqueredirect' || response.ok) {
        onSignedOut?.();
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- rechargement complet voulu a la deconnexion, comme ShellAccountMenu (2026-12-23)
        window.location.assign('/login');
        return;
      }
      setError(t('signOutFailed'));
    } catch {
      setError(t('connectionError'));
    }
    setSigningOut(false);
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const clock = now
    ? now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', timeZone })
    : '';
  const date = now
    ? capitalizeFirst(
        now.toLocaleDateString(locale, {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          timeZone,
        }),
      )
    : '';

  return (
    <>
      {/* Warning banner (before full lock) */}
      <AnimatePresence>
        {isWarning && !isLocked && (
          <motion.div
            initial={{ y: -60, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -60, opacity: 0 }}
            transition={{ type: 'spring', damping: 20, stiffness: 300 }}
            className="fixed top-0 left-0 right-0 z-50 flex items-center justify-center bg-app-text px-4 py-2.5 text-sm font-medium text-app-bg"
          >
            <span>{t('lockingIn', { time: formatTime(remainingSeconds) })}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Full lock screen */}
      <AnimatePresence>
        {isLocked && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
            className="fixed inset-0 z-[100] flex items-center justify-center p-6"
            onClick={mode === 'overlay' ? handleOverlayUnlock : undefined}
          >
            {/* Backdrop */}
            <div className="absolute inset-0 bg-app-bg/95 backdrop-blur-2xl" />

            {/* Content */}
            <motion.div
              initial={{ y: 8, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.05, duration: 0.35, ease: 'easeOut' }}
              className="relative z-10 flex w-full max-w-sm flex-col items-center text-center"
              onClick={mode === 'password' ? (e) => e.stopPropagation() : undefined}
            >
              <p className="text-xs font-medium uppercase tracking-[0.2em] text-app-text-muted">
                {tenantName}
              </p>

              <p
                className="mt-6 text-6xl font-light tabular-nums tracking-tight text-app-text sm:text-7xl"
                suppressHydrationWarning
              >
                {clock}
              </p>
              <p className="mt-2 text-sm text-app-text-secondary" suppressHydrationWarning>
                {date}
              </p>

              <p className="mt-10 text-sm text-app-text-muted">{t('sessionLocked')}</p>

              {mode === 'overlay' ? (
                <p className="mt-2 text-sm text-app-text-secondary">{t('clickToUnlock')}</p>
              ) : (
                <form
                  method="post"
                  onSubmit={handlePasswordUnlock}
                  className="mt-6 w-full max-w-xs space-y-3"
                >
                  <p className="truncate text-left text-xs text-app-text-muted">{userEmail}</p>
                  <div className="relative">
                    <Input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder={t('password')}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setError('');
                      }}
                      required
                      autoFocus
                      className="h-12 rounded-xl border-app-border bg-app-elevated pr-12 text-app-text placeholder:text-app-text-muted"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={showPassword ? t('hidePassword') : t('showPassword')}
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-1 top-1/2 h-10 w-10 -translate-y-1/2 text-app-text-muted hover:text-app-text"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </Button>
                  </div>

                  {error && <p className="text-left text-sm text-status-error">{error}</p>}

                  {sessionExpired && (
                    <div className="space-y-2 text-left">
                      <p className="text-sm text-status-error">{t('sessionExpired')}</p>
                      <Button asChild variant="outline" className="h-12 w-full rounded-xl">
                        {/* Chemin interne uniquement: le parametre `redirect` est revalide a la connexion. */}
                        <a href={`/login?redirect=${encodeURIComponent(pathname || '/')}`}>
                          {t('signInAgain')}
                        </a>
                      </Button>
                    </div>
                  )}

                  <Button
                    type="submit"
                    disabled={loading || !password || sessionExpired}
                    className="h-12 w-full rounded-xl font-semibold"
                  >
                    {loading ? t('verifying') : t('unlock')}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={handleSignOut}
                    disabled={signingOut}
                    className="h-10 w-full rounded-xl text-app-text-secondary hover:text-app-text"
                  >
                    {t('signOut')}
                  </Button>
                  {TURNSTILE_SITE_KEY && (
                    <SecurityCheck
                      siteKey={cleControleSupabase(TURNSTILE_SITE_KEY).siteKey}
                      invisible={cleControleSupabase(TURNSTILE_SITE_KEY).invisible}
                      token={captchaToken}
                      onToken={setCaptchaToken}
                      widgetRef={widgetRef}
                    />
                  )}
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
