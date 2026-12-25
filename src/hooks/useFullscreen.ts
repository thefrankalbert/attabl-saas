'use client';

import { useState, useEffect, useCallback } from 'react';

export function useFullscreen() {
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Sync state when user exits fullscreen via Escape key or browser controls
  useEffect(() => {
    const onChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // Le plein ecran de l'application s'applique tout de suite; celui du
  // navigateur est un plus. Un navigateur integre laisse la demande sans reponse
  // et l'iPhone ne l'a pas : le bouton ne faisait alors rien.
  const toggleFullscreen = useCallback(() => {
    setIsFullscreen(!isFullscreen);
    if (isFullscreen) {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }, [isFullscreen]);

  return { isFullscreen, toggleFullscreen };
}
