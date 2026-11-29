import { describe, it, expect, vi, afterEach } from 'vitest';
import { KDS_UPDATE_MESSAGE, askPageToReload, isKitchenScreenUrl } from '../sw-kitchen-reload';

describe('isKitchenScreenUrl', () => {
  it.each([
    'https://radisson.attabl.com/admin/kitchen',
    'https://radisson.attabl.com/admin/kitchen/',
    'https://attabl.com/sites/x/admin/kitchen',
    'https://attabl.com/sites/x/admin/kitchen?zone=bar',
  ])('ecran cuisine: %s', (url) => {
    expect(isKitchenScreenUrl(url)).toBe(true);
  });

  it.each([
    'https://radisson.attabl.com/admin/orders',
    'https://radisson.attabl.com/admin/kitchen/foo',
    'https://attabl.com/sites/x/admin/orders',
    'https://attabl.com/admin/kitchenette',
    'pas une adresse',
    '',
  ])('autre ecran ou adresse invalide: %s', (url) => {
    expect(isKitchenScreenUrl(url)).toBe(false);
  });
});

describe('askPageToReload', () => {
  afterEach(() => vi.useRealTimers());

  it('la page repond (nouveau code) : true, le worker ne rechargera pas lui-meme', async () => {
    const client = {
      postMessage: (message: unknown, transfer: Transferable[]) => {
        expect(message).toEqual({ type: KDS_UPDATE_MESSAGE });
        (transfer[0] as MessagePort).postMessage('ack');
      },
    };
    await expect(askPageToReload(client, 1_000)).resolves.toBe(true);
  });

  it('la page ne repond pas (ancien code, qui n ecoute pas) : false apres le delai', async () => {
    vi.useFakeTimers();
    const client = { postMessage: vi.fn() };
    const asked = askPageToReload(client, 2_000);
    await vi.advanceTimersByTimeAsync(1_999);
    let settled = false;
    void asked.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    await expect(asked).resolves.toBe(false);
    expect(client.postMessage).toHaveBeenCalledTimes(1);
  });
});
