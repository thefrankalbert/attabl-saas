'use client';

import { useTheme } from 'next-themes';
import { Sun, Moon } from '@/lib/icons';
import { useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/shared/segmented-control';
import { ComputerIcon, Moon02Icon, Sun03Icon } from '@hugeicons/core-free-icons';

const THEMES = [
  { value: 'system', label: "Theme de l'appareil", icon: ComputerIcon, iconOnly: true },
  { value: 'light', label: 'Mode clair', icon: Sun03Icon, iconOnly: true },
  { value: 'dark', label: 'Mode sombre', icon: Moon02Icon, iconOnly: true },
];

interface ThemeToggleProps {
  /** Additional CSS classes for the button */
  className?: string;
  /** Size of the icon in pixels (default: 16 = w-4 h-4) */
  iconSize?: number;
  /** Optional label rendered next to the icon (for inline menu usage) */
  label?: string;
  /** Trois positions: appareil, clair, sombre. */
  variant?: 'button' | 'segmented';
}

/** SSR-safe mount detection without useEffect + setState */
const emptySubscribe = () => () => {};
function useMounted() {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

/**
 * Reusable dark/light mode toggle button.
 * Uses next-themes (root-level ThemeProvider) so it works on any page.
 * Renders a placeholder on server to avoid hydration mismatch.
 */
export function ThemeToggle({
  className,
  iconSize = 16,
  label,
  variant = 'button',
}: ThemeToggleProps) {
  const { theme, resolvedTheme, systemTheme, setTheme } = useTheme();
  const mounted = useMounted();

  const defaultClass = label
    ? 'flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-app-text-secondary hover:text-app-text hover:bg-app-hover transition-colors w-full text-left'
    : 'w-8 h-8 flex items-center justify-center rounded-lg text-app-text-muted hover:bg-app-hover hover:text-app-text-secondary transition-colors touch-manipulation';

  if (!mounted) {
    return (
      <div
        className={
          className ??
          (label
            ? 'flex items-center gap-3 px-3 py-2 h-9'
            : 'w-8 h-8 flex items-center justify-center rounded-lg')
        }
      />
    );
  }

  const isDark = resolvedTheme === 'dark';

  const toggle = () => {
    const next = isDark ? 'light' : 'dark';
    // Revenir au theme de l'appareil = le suivre de nouveau.
    setTheme(next === systemTheme ? 'system' : next);
  };

  if (variant === 'segmented') {
    return (
      <SegmentedControl
        label="Theme"
        className="w-auto"
        value={theme === 'light' || theme === 'dark' ? theme : 'system'}
        onValueChange={setTheme}
        options={THEMES}
      />
    );
  }

  return (
    <Button
      variant="ghost"
      onClick={toggle}
      className={className ?? defaultClass}
      title={isDark ? 'Mode clair' : 'Mode sombre'}
      aria-label={isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}
    >
      {isDark ? (
        <Sun className="shrink-0" style={{ width: iconSize, height: iconSize }} />
      ) : (
        <Moon className="shrink-0" style={{ width: iconSize, height: iconSize }} />
      )}
      {label && <span>{label}</span>}
    </Button>
  );
}
