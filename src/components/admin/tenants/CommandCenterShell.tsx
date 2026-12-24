'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { THEME_COOKIE, writeShellPref } from '@/lib/admin-shell-prefs';
import { cn } from '@/lib/utils';

/**
 * Meme reglage clair/sombre que le tableau de bord (cookie THEME_COOKIE). La
 * logique est celle d'AdminLayoutClient: le serveur dessine le bon theme, et le
 * navigateur ne le corrige que si la preference du systeme a change.
 */
export function useShellTheme(initialDark: boolean | undefined, followsSystem: boolean) {
  const [isDark, setIsDark] = useState(initialDark ?? false);

  // Ancien cookie de theme de cette page: efface a la premiere visite.
  useEffect(() => {
    document.cookie = 'attabl-cc-theme=; path=/; max-age=0';
  }, []);

  useEffect(() => {
    if (!followsSystem) return;
    const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    writeShellPref(THEME_COOKIE, systemDark ? 'system-dark' : 'system-light');
    if (systemDark !== initialDark) queueMicrotask(() => setIsDark(systemDark));
  }, [initialDark, followsSystem]);

  const toggle = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      // Revenir au theme de l'appareil = le suivre de nouveau.
      const matchesSystem = window.matchMedia('(prefers-color-scheme: dark)').matches === next;
      const value = next ? 'dark' : 'light';
      writeShellPref(THEME_COOKIE, matchesSystem ? `system-${value}` : value);
      return next;
    });
  }, []);

  return { isDark, toggle };
}

/**
 * Shell de premier niveau de /admin/tenants: la page n'est pas sous
 * AdminLayoutClient, elle ancre donc son propre viewport (h-dvh).
 */
export function CommandCenterShell({ isDark, children }: { isDark: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        'admin-shell flex h-dvh flex-col overflow-x-clip bg-background text-foreground',
        isDark && 'dark',
      )}
    >
      {children}
    </div>
  );
}
