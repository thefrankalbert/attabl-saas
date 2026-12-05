export type Platform = 'ios' | 'android' | 'other';

interface PlatformHints {
  maxTouchPoints?: number;
  platform?: string;
}

/**
 * Plateforme de l'appareil, depuis le user-agent. Fonction pure: utilisable cote
 * serveur (en-tete) comme cote client. iPadOS recent se declare en Macintosh: le
 * nombre de points tactiles le distingue d'un vrai Mac.
 */
export function detectPlatform(ua: string, hints: PlatformHints = {}): Platform {
  if (/iPhone|iPad|iPod/.test(ua)) return 'ios';
  const macLike = /Macintosh/.test(ua) || hints.platform === 'MacIntel';
  if (macLike && (hints.maxTouchPoints ?? 0) > 1) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'other';
}

/** Meme detection, lue dans le navigateur. A appeler hors du rendu (effet, gestionnaire). */
export function detectClientPlatform(): Platform {
  if (typeof navigator === 'undefined') return 'other';
  return detectPlatform(navigator.userAgent, {
    maxTouchPoints: navigator.maxTouchPoints,
    platform: navigator.platform,
  });
}

/** Application installee sur l'ecran d'accueil (Android/Chrome ou iOS Safari). */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** Navigateurs integres aux applications de messagerie et de reseaux sociaux. */
const IN_APP_BROWSER =
  /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Messenger|TikTok|musical_ly|Bytedance|Line\/|Snapchat|MicroMessenger|GSA\//;
/** Navigateurs iOS autres que Safari (Chrome, Firefox, Edge, Opera, Brave). */
const IOS_OTHER_BROWSER = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo/;

/**
 * Safari iOS "pur": le seul navigateur ou l'on peut toucher Partager puis
 * "Sur l'ecran d'accueil". Les vues web integrees (WhatsApp, Instagram,
 * Facebook...) n'ont pas le jeton `Safari/`; on exclut aussi leurs jetons par
 * securite, ainsi que les navigateurs tiers dont le menu est different.
 */
export function isIosSafari(ua: string): boolean {
  return /Safari\//.test(ua) && !IN_APP_BROWSER.test(ua) && !IOS_OTHER_BROWSER.test(ua);
}
