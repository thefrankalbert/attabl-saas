'use client';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { createLayerStack } from '@/lib/layer-stack';
import { layerEntryState, parseLayer } from '@/lib/nav-depth';
import { detectClientPlatform, isStandalone, type Platform } from '@/lib/platform';
import { AppShellContext, type AppShellValue } from './app-shell-context';
import { cn } from '@/lib/utils';
import { IosSwipeBack } from './IosSwipeBack';
import { useNavigationMemory } from './useNavigationMemory';

const subscribeNever = () => () => {};

interface AppShellProviderProps {
  className?: string;
  style?: CSSProperties;
  initialPlatform: Platform;
  children: ReactNode;
}

/**
 * Coque de l'espace client: rend le conteneur `.tenant-client` (avec
 * `data-platform`, lu par le CSS des barres) et porte le registre de couches.
 * La plateforme vient du user-agent cote serveur (rendu sans flash) puis est
 * corrigee cote client (iPadOS se declare en Macintosh).
 */
export function AppShellProvider({
  className,
  style,
  initialPlatform,
  children,
}: AppShellProviderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const containerRef = useRef<HTMLDivElement>(null);

  const platform = useSyncExternalStore(
    subscribeNever,
    detectClientPlatform,
    () => initialPlatform,
  );
  const standalone = useSyncExternalStore(subscribeNever, isStandalone, () => false);

  const [stack] = useState(() =>
    createLayerStack({
      push: (depth) => window.history.pushState(layerEntryState(window.history.state, depth), ''),
      back: () => window.history.back(),
    }),
  );

  useEffect(() => {
    const onPopState = (e: PopStateEvent) => stack.popstate(parseLayer(e.state));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [stack]);

  const { canGoBack, markReplace } = useNavigationMemory(pathname);

  const value = useMemo<AppShellValue>(
    () => ({
      platform,
      standalone,
      stack,
      closeAndNavigate: (layerId, href) => {
        if (stack.closeAndNavigate(layerId) === 'replace') {
          markReplace();
          router.replace(href);
        } else router.push(href);
        return true;
      },
      goBack: (fallbackHref) => {
        if (canGoBack()) router.back();
        else {
          markReplace();
          router.replace(fallbackHref);
        }
      },
    }),
    [platform, standalone, stack, router, canGoBack, markReplace],
  );

  return (
    <AppShellContext.Provider value={value}>
      <div
        ref={containerRef}
        className={cn('group/app', className)}
        style={style}
        data-platform={platform}
        data-standalone={standalone ? 'true' : 'false'}
      >
        {children}
        <IosSwipeBack containerRef={containerRef} canGoBack={canGoBack} />
      </div>
    </AppShellContext.Provider>
  );
}
