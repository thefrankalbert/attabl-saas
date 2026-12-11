interface NativeCaptchaWindow {
  webkit?: { messageHandlers?: { attablCaptcha?: { postMessage?: (token: string) => void } } };
}

/** Vrai si la page est ouverte dans l'application native (WKWebView d'ATFoods). */
export function hasNativeCaptchaChannel(
  win: NativeCaptchaWindow = window as NativeCaptchaWindow,
): boolean {
  return typeof win.webkit?.messageHandlers?.attablCaptcha?.postMessage === 'function';
}

/**
 * Remet le jeton a l'application native, et SEULEMENT par ce canal: ni
 * postMessage vers une origine, ni URL, ni stockage. Sans canal (navigateur
 * ordinaire), rien n'est envoye. Rend vrai si le jeton est parti.
 */
export function sendCaptchaTokenToApp(
  token: string,
  win: NativeCaptchaWindow = window as NativeCaptchaWindow,
): boolean {
  const handler = win.webkit?.messageHandlers?.attablCaptcha;
  if (!token || typeof handler?.postMessage !== 'function') return false;
  handler.postMessage(token);
  return true;
}
