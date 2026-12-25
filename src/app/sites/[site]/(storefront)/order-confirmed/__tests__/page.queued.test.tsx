// @vitest-environment happy-dom
// Commande mise en file puis envoyee (ou perdue): la page doit le dire, et la
// commande doit entrer dans "Mes commandes". Vraie file, vrai bandeau, vraie page.
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { createOutbox } from '@/lib/offline/outbox';
import { createIdbOutboxStore } from '@/lib/offline/outbox-idb';
import { replayOrderEntry } from '@/lib/offline/outbox-replay';
import { useOrderOutbox } from '@/hooks/useOrderOutbox';
import { StorefrontOfflineIndicator } from '@/components/tenant/client/StorefrontOfflineIndicator';

const replace = vi.hoisted(() => vi.fn());
const locale = vi.hoisted(() => ({ value: 'fr-FR' }));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('queued=1&ref=r1'),
  useRouter: () => ({ replace }),
  usePathname: () => '/sites/resto/order-confirmed',
}));
vi.mock('next-intl', () => ({
  useTimeZone: () => 'Africa/Abidjan',
  useTranslations: () => (key: string) => key,
  useLocale: () => locale.value,
}));
vi.mock('@/contexts/TenantContext', () => ({
  useTenant: () => ({ slug: 'resto', tenantId: 't1', tenant: { currency: 'XOF' } }),
}));
vi.mock('@/contexts/CurrencyContext', () => ({
  useDisplayCurrency: () => ({ formatDisplayPrice: (n: number) => String(n) }),
}));
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/hooks/useNetworkStatus', () => ({
  useNetworkStatus: () => ({ isOnline: true, wasOffline: false }),
}));
vi.mock('@/hooks/useClientOrderNotification', () => ({
  useClientOrderNotification: () => ({ permissionState: 'granted' }),
}));
vi.mock('@/components/tenant/app-shell/AppNavBar', () => ({ AppNavBar: () => null }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));

import OrderConfirmedPage from '../page';

const store = createIdbOutboxStore();
const outbox = createOutbox(store);
const queue = (over: { siteSlug?: string; now?: number; endpoint?: string; id?: string } = {}) =>
  outbox.enqueue({ id: 'r1', endpoint: '/api/orders', body: {}, now: Date.now(), ...over });
const server = (status: number, body: object) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );
const accepted = () => server(200, { success: true, orderId: 'o9' });
const orderIds = (slug = 'resto') =>
  JSON.parse(localStorage.getItem(`attabl_${slug}_order_ids`) || '[]') as string[];
/** Le chemin du service worker: un drain sans React. */
const serviceWorkerDrain = () => outbox.drain((entry) => replayOrderEntry(entry));
const screenAndBanner = () =>
  render(
    <>
      <StorefrontOfflineIndicator slug="resto" />
      <OrderConfirmedPage />
    </>,
  );
const arrived = () =>
  waitFor(() => expect(replace).toHaveBeenCalled(), { timeout: 3000 }).then(() =>
    expect(replace.mock.calls[0][0]).toMatch(/order-confirmed\?orderId=o9$/),
  );

describe('commande en file: la page dit ce qu il en est advenu', () => {
  afterEach(async () => {
    cleanup();
    replace.mockReset();
    locale.value = 'fr-FR';
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    for (const e of await store.getAll()) await store.delete(e.id);
    await store.clearRejected!((await store.listRejected!()).map((e) => e.id));
  });

  it('envoyee par la page: elle est arrivee et entre dans Mes commandes', async () => {
    accepted();
    await queue();
    screenAndBanner();
    await arrived();
    expect(orderIds()).toEqual(['o9']);
    expect(await store.listRejected!()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'close' })).toBeNull();
  });

  it('envoyee par le service worker: meme resultat', async () => {
    accepted();
    await queue();
    await serviceWorkerDrain();
    screenAndBanner();
    await arrived();
    expect(orderIds()).toEqual(['o9']);
    expect(await store.listRejected!()).toEqual([]);
  });

  it('refusee: la page dit pourquoi, sans jamais dire arrivee', async () => {
    server(400, { error: 'Cet article n est plus disponible' });
    await queue();
    screenAndBanner();
    await screen.findByText('orderRefusedTitle', {}, { timeout: 3000 });
    expect(screen.getByText('Cet article n est plus disponible')).toBeInTheDocument();
    expect(screen.getByText('backToMenu')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    expect(orderIds()).toEqual([]);
  });

  it('refusee avec details: l article est nomme', async () => {
    server(400, {
      error: 'Certains articles ne sont plus valides',
      details: ['Poulet braise n est plus disponible'],
    });
    await queue();
    screenAndBanner();
    expect(
      await screen.findByText(
        'Certains articles ne sont plus valides : Poulet braise n est plus disponible',
        {},
        { timeout: 3000 },
      ),
    ).toBeInTheDocument();
  });

  it('caisse: le motif reste celui du serveur, sans les details', async () => {
    server(400, { error: 'Certains articles ne sont plus disponibles', details: ['Poulet'] });
    await queue({ id: 'vente', endpoint: '/api/orders/pos' });
    await serviceWorkerDrain();
    const [sale] = await store.listRejected!();
    expect(sale.lastError).toBe('Certains articles ne sont plus disponibles');
  });

  it('arrivee mais reseau retombe: l ecran d attente reste', async () => {
    accepted();
    await queue();
    await serviceWorkerDrain();
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    screenAndBanner();
    await waitFor(() => expect(orderIds()).toEqual(['o9']));
    await act(() => new Promise((resolve) => setTimeout(resolve, 1100)));
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByText('orderQueuedTitle')).toBeInTheDocument();
    onLine.mockReturnValue(true);
    await arrived();
  });

  it('abandonnee sur une erreur serveur: aucun code brut a l ecran', async () => {
    await store.put({
      id: 'r1',
      endpoint: '/api/orders',
      body: {},
      createdAt: Date.now(),
      attempts: 12,
    });
    server(500, {});
    screenAndBanner();
    // Le serveur l'a peut-etre enregistree avant de tomber: ne pas dire "non envoyee".
    await screen.findByText('orderUnconfirmedTitle', {}, { timeout: 3000 });
    expect(screen.getByText('orderExpiredCallWaiter')).toBeInTheDocument();
    expect(screen.queryByText('orderRefusedTitle')).toBeNull();
    expect(screen.queryByText('http_500')).toBeNull();
  });

  it('expiree: la page le dit', async () => {
    accepted();
    await queue({ now: 0 });
    screenAndBanner();
    await screen.findByText('orderUnconfirmedWhy', {}, { timeout: 3000 });
    expect(screen.queryByText('expired')).toBeNull();
    expect(replace).not.toHaveBeenCalled();
  });

  it('en anglais: refusee, sans la phrase francaise du serveur', async () => {
    locale.value = 'en-US';
    server(400, { error: 'Plat retire de la carte' });
    await queue();
    screenAndBanner();
    await screen.findByText('orderRefusedTitle', {}, { timeout: 3000 });
    expect(screen.queryByText('Plat retire de la carte')).toBeNull();
  });

  it('a valider par un serveur: la page suivante le sait', async () => {
    server(200, { success: true, orderId: 'o9', awaitingValidation: true });
    await queue();
    screenAndBanner();
    await waitFor(() => expect(replace).toHaveBeenCalled(), { timeout: 3000 });
    expect(replace.mock.calls[0][0]).toMatch(/orderId=o9&validation=1$/);
  });

  it('stockage plein: la page bascule et la preuve reste pour plus tard', async () => {
    accepted();
    await queue();
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    });
    screenAndBanner();
    await arrived();
    expect(await store.listRejected!()).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'close' })).toBeNull();
    vi.unstubAllGlobals();
    accepted();
    cleanup();
    screenAndBanner();
    await waitFor(() => expect(orderIds()).toEqual(['o9']));
    await waitFor(async () => expect(await store.listRejected!()).toEqual([]));
  });

  it('bandeau ferme puis page rechargee: toujours refusee', async () => {
    server(400, { error: 'Plat retire de la carte' });
    await queue();
    screenAndBanner();
    fireEvent.click(await screen.findByRole('button', { name: 'close' }));
    await waitFor(async () => expect(await store.listRejected!()).toEqual([]));
    cleanup();
    screenAndBanner();
    expect(await screen.findByText('orderRefusedTitle')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('page rechargee pendant l attente: elle reprend puis bascule', async () => {
    server(503, {});
    await queue();
    screenAndBanner();
    await screen.findByText('orderQueuedTitle');
    cleanup();
    accepted();
    screenAndBanner();
    await arrived();
  });

  it('entree d un autre restaurant: son identifiant va dans SA liste', async () => {
    accepted();
    await queue({ id: 'autre', siteSlug: 'voisin' });
    await serviceWorkerDrain();
    screenAndBanner();
    await waitFor(() => expect(orderIds('voisin')).toEqual(['o9']));
    expect(orderIds()).toEqual([]);
    expect(replace).not.toHaveBeenCalled();
  });

  it('page quittee: la minuterie est arretee', async () => {
    const start = vi.spyOn(window, 'setInterval');
    const stop = vi.spyOn(window, 'clearInterval');
    const { unmount } = render(<OrderConfirmedPage />);
    const timers = start.mock.results.map((result) => result.value);
    expect(timers.length).toBeGreaterThan(0);
    act(() => unmount());
    for (const timer of timers) expect(stop).toHaveBeenCalledWith(timer);
  });

  it('caisse inchangee: la vente avec remarque reste, la preuve du convive n y est pas', async () => {
    accepted();
    await queue();
    await serviceWorkerDrain();
    await queue({ id: 'vente', endpoint: '/api/orders/pos' });
    server(200, { success: true, due: 500 });
    await serviceWorkerDrain();
    const staff = renderHook(() => useOrderOutbox());
    await waitFor(() => expect(staff.result.current.rejected.map((e) => e.id)).toEqual(['vente']));
    expect(staff.result.current.rejected[0].notice?.due).toBe(500);
    expect(await store.listRejected!()).toHaveLength(2);
  });
});
