// @vitest-environment happy-dom
// La page hors ligne est precachee SANS ses fichiers JavaScript : tout doit
// marcher avec le seul HTML et son script en ligne.
import { runInNewContext } from 'node:vm';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-csp-nonce': 'n1' }) }));

import OfflinePage from '../page';

const page = async () =>
  new DOMParser().parseFromString(renderToStaticMarkup(await OfflinePage()), 'text/html');

/** Execute le script de la page avec un reseau et un rechargement simules. */
async function run(fetchImpl: () => Promise<unknown>) {
  const code = (await page()).querySelector('script')!.textContent!;
  const listeners: Record<string, () => void> = {};
  const reload = vi.fn();
  let tick = () => {};
  runInNewContext(code, {
    addEventListener: (name: string, fn: () => void) => (listeners[name] = fn),
    setInterval: (fn: () => void) => (tick = fn),
    fetch: fetchImpl,
    location: { reload },
  });
  return { listeners, reload, tick: () => tick() };
}

describe('page hors ligne', () => {
  afterEach(() => vi.restoreAllMocks());

  it('script autorise par la CSP, lien "Reessayer" natif, aucun rechargement periodique', async () => {
    const html = await page();
    expect(html.querySelector('script')?.getAttribute('nonce')).toBe('n1');
    expect(html.querySelector('meta[http-equiv="refresh"]')).toBeNull();
    const retry = [...html.querySelectorAll('a')].find((a) => a.textContent?.includes('essayer'));
    expect(retry?.getAttribute('href')).toBe('');
  });

  it('retour du reseau annonce : recharge tout de suite', async () => {
    const { listeners, reload } = await run(() => Promise.reject(new Error('hors ligne')));
    listeners.online();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('aucune annonce : recharge quand le serveur repond, jamais avant', async () => {
    let up = false;
    const { reload, tick } = await run(() =>
      up ? Promise.resolve({}) : Promise.reject(new Error('hors ligne')),
    );
    tick();
    await Promise.resolve().then(() => undefined);
    expect(reload).not.toHaveBeenCalled();
    up = true;
    tick();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });
});
