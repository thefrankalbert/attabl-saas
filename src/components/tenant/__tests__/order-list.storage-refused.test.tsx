// @vitest-environment happy-dom
// Stockage refuse ou plein : la commande passee reste dans "Mes commandes" le
// temps de la page, sans que la preuve d'arrivee soit declaree gardee.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, renderHook, screen } from '@testing-library/react';
import type { Outbox, OutboxEntry } from '@/lib/offline/outbox';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/contexts/CurrencyContext', () => ({ useDisplayCurrency: () => ({}) }));
vi.mock('@/components/tenant/app-shell/app-shell-context', () => ({
  useAppShell: () => ({ closeAndNavigate: vi.fn() }),
  useLayer: () => 'layer',
}));
vi.mock('@/lib/storefront-href', () => ({ useStorefrontHref: () => (path: string) => path }));

const refused = () => {
  throw new DOMException('The operation is insecure.', 'SecurityError');
};
const full = () => {
  throw new DOMException('full', 'QuotaExceededError');
};

const MODES = {
  'stockage refuse': () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(refused);
  },
  'stockage plein': () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(full);
  },
};

describe.each(Object.entries(MODES))('%s', (_name, block) => {
  beforeEach(() => {
    vi.resetModules();
    window.localStorage.clear();
    block();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('la commande est listee, comptee et reconnue comme la sienne', async () => {
    const { rememberOrderId } = await import('@/lib/offline/guest-outcome');
    const { getStoredOrderIds } = await import('../client-orders/types');
    const { useClientSettings } = await import('../client-settings/useClientSettings');
    const { TableOccupiedNotice } = await import('../TableOccupiedNotice');

    expect(rememberOrderId('resto', 'o-1')).toBe(false);
    // Le second essai ne doit pas croire la copie memoire "ecrite".
    expect(rememberOrderId('resto', 'o-1')).toBe(false);
    expect(getStoredOrderIds('resto')).toEqual(['o-1']);
    expect(renderHook(() => useClientSettings('resto')).result.current.orderCount).toBe('1');
    render(<TableOccupiedNotice occupied tenantSlug="resto" tableNumber="T1" />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it("la preuve d'arrivee reste dans le journal, et le sort reste lisible", async () => {
    const { settleGuestOrders, readGuestOutcome } = await import('@/lib/offline/guest-outcome');
    const clearRejected = vi.fn();
    const entry = { id: 'ref-1', arrived: { orderId: 'o-1' } } as unknown as OutboxEntry;
    const outbox = { clearRejected } as unknown as Outbox;

    await settleGuestOrders(outbox, [entry], 'resto');
    await settleGuestOrders(outbox, [entry], 'resto');
    expect(clearRejected).not.toHaveBeenCalled();
    expect(readGuestOutcome('ref-1')).toMatchObject({ orderId: 'o-1' });
  });
});

describe('seule la cle des sorts est refusee', () => {
  afterEach(() => vi.unstubAllGlobals());

  it("la commande est listee, mais la preuve d'arrivee reste dans le journal", async () => {
    vi.resetModules();
    // Faux stockage : le vrai garde les espions des essais precedents (happy-dom).
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => kept.get(key) ?? null,
      removeItem: (key: string) => kept.delete(key),
      setItem: (key: string, value: string) => {
        if (key === 'attabl_queued_outcomes') full();
        kept.set(key, value);
      },
    });
    const { settleGuestOrders } = await import('@/lib/offline/guest-outcome');
    const clearRejected = vi.fn();
    const entry = { id: 'ref-1', arrived: { orderId: 'o-1' } } as unknown as OutboxEntry;

    await settleGuestOrders({ clearRejected } as unknown as Outbox, [entry], 'resto');
    expect(kept.get('attabl_resto_order_ids')).toBe('["o-1"]');
    expect(clearRejected).not.toHaveBeenCalled();
  });
});
