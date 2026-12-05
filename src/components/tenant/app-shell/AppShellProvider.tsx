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
import { isNavDirection, navDirection } from '@/lib/nav-direction';
import { detectClientPlatform, isStandalone, type Platform } from '@/lib/platform';
import { AppShellContext, type AppShellValue } from './app-shell-context';
import { cn } from '@/lib/utils';
import { IosSwipeBack } from './IosSwipeBack';
import { useNavigationMemory } from './useNavigationMemory';
import {
  animatedHistoryBack,
  fadeInAfterSystemBack,
  isAnimatedBackRunning,
} from './app-transitions';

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
  const pathnameRef = useRef(pathname);
  const pathChangedAtRef = useRef(0);
  useEffect(() => {
    pathnameRef.current = pathname;
    pathChangedAtRef.current = performance.now();
  }, [pathname]);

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

  // Sens des transitions d'ecran (AppMain): un toucher sur un lien ou un bouton
  // annonce un ecran pousse, sauf sens explicite (`data-nav-dir`, ex. onglets).
  // Retour systeme: glissement arriere sur Android et ordinateur ; sur iOS,
  // Safari anime deja son propre geste retour, donc rien en plus.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!(e.target instanceof Element)) return;
      const el = e.target.closest('a[href],button,[role="button"]');
      if (!el) return;
      const explicit = el.closest('[data-nav-dir]')?.getAttribute('data-nav-dir');
      if (isNavDirection(explicit)) navDirection.mark(explicit, true);
      else navDirection.mark('forward');
    };
    const onPop = () => {
      navDirection.markFromPopstate(platform === 'ios' ? 'none' : 'back');
      // React ne fait pas de transition sur un popstate: retour systeme Android
      // ou ordinateur vers un autre ecran = fondu d'entree. iOS: le navigateur
      // (ou le geste de la coque en mode installe) anime deja.
      if (
        platform !== 'ios' &&
        !isAnimatedBackRunning() &&
        // L'ecran peut etre deja rendu quand popstate arrive (selon l'ordre des
        // ecouteurs): changement d'ecran = chemin different OU qui vient de changer.
        (window.location.pathname !== pathnameRef.current ||
          performance.now() - pathChangedAtRef.current < 150)
      ) {
        requestAnimationFrame(fadeInAfterSystemBack);
      }
    };
    document.addEventListener('click', onClick, true);
    // Capture: passe avant l'ecouteur de Next, qui rend la page de suite.
    window.addEventListener('popstate', onPop, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('popstate', onPop, true);
    };
  }, [platform]);

  const { canGoBack, markReplace } = useNavigationMemory(pathname);

  const value = useMemo<AppShellValue>(
    () => ({
      platform,
      standalone,
      stack,
      closeAndNavigate: (layerId, href) => {
        navDirection.mark('forward', true);
        if (stack.closeAndNavigate(layerId) === 'replace') {
          markReplace();
          router.replace(href);
        } else router.push(href);
        return true;
      },
      goBack: (fallbackHref) => {
        navDirection.mark('back', true);
        if (canGoBack()) animatedHistoryBack(platform, () => router.back());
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
