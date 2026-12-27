// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { readScannedTable, saveScannedTable } from '@/hooks/useScannedTable';
import CartPage from '../page';

// The cart is the only place that writes orders.table_number: it reads the
// scanned table at order time. It MUST read it through the same helper every
// QR entry writes with, or a key drift silently sends the order without table.

const submitOrder = vi.fn();
const push = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
const path = vi.hoisted(() => ({ value: '/sites/resto/cart' }));
const tenantCtx = vi.hoisted(() => ({ orderingPaused: false }));
const cartState = vi.hoisted(() => ({ empty: false, quantity: 1 }));

vi.mock('@/lib/offline/submit-order', () => ({
  submitOrder: (...args: unknown[]) => submitOrder(...args),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace, back: vi.fn() }),
  usePathname: () => path.value,
}));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) =>
    values?.num ? `${key}:${values.num}` : key,
  useLocale: () => 'fr-FR',
}));
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
vi.mock('@/contexts/CartContext', () => ({
  useCart: () => ({
    items: cartState.empty
      ? []
      : [{ id: 'item-1', name: 'Poulet', price: 2500, quantity: cartState.quantity }],
    updateQuantity: vi.fn(),
    removeFromCart: vi.fn(),
    addToCart: vi.fn(),
    clearCart: vi.fn(),
    notes: '',
    setNotes: vi.fn(),
    currentRestaurantId: 'tenant-1',
    subtotal: 2500,
    taxAmount: 0,
    serviceChargeAmount: 0,
    discountAmount: 0,
    grandTotal: 2500,
    enableTax: false,
    enableServiceCharge: false,
    taxRate: 0,
    serviceChargeRate: 0,
    currencyCode: 'XOF',
    appliedCoupon: null,
    applyCoupon: vi.fn(),
    removeCoupon: vi.fn(),
  }),
}));
vi.mock('@/contexts/TenantContext', () => ({
  useTenant: () => ({
    slug: 'resto',
    tenant: { name: 'Resto' },
    orderingPaused: tenantCtx.orderingPaused,
  }),
}));
vi.mock('@/contexts/CurrencyContext', () => ({
  useDisplayCurrency: () => ({
    formatDisplayPrice: (n: number) => String(n),
    resolveAndFormatPrice: (n: number) => String(n),
    displayCurrency: 'XOF',
  }),
}));
vi.mock('@/hooks/useCartSuggestions', () => ({
  useCartSuggestions: () => ({ upsellItems: [], isLoadingUpsell: false }),
}));
vi.mock('@/components/tenant/cart/CartItemsList', () => ({
  CartItemsList: () => null,
  getCartItemKey: (item: { id: string }) => item.id,
}));
vi.mock('@/components/tenant/cart/UpsellSection', () => ({ UpsellSection: () => null }));
vi.mock('@/components/tenant/cart/PromoSection', () => ({ PromoSection: () => null }));
vi.mock('@/components/tenant/cart/TipSection', () => ({ TipSection: () => null }));
vi.mock('@/components/tenant/cart/OrderSummary', () => ({ OrderSummary: () => null }));

describe('cart - table attached to the order', () => {
  beforeEach(() => {
    tenantCtx.orderingPaused = false;
    cartState.empty = false;
    cartState.quantity = 1;
    localStorage.clear();
    submitOrder.mockReset();
    submitOrder.mockResolvedValue({ status: 'sent', data: { orderId: 'order-1' } });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ valid: true }), { status: 200 })),
    );
  });

  it('sends the table saved by a QR scan with the order and shows it', async () => {
    saveScannedTable('resto', 'TER-1', 'abcdefghijklmnopqrstuv');
    render(<CartPage />);

    expect(screen.getByText(/tableLabel:TER-1/)).toBeInTheDocument();

    fireEvent.click(screen.getByText('confirmOrder'));
    await waitFor(() => expect(submitOrder).toHaveBeenCalledTimes(1));
    const [{ body }] = submitOrder.mock.calls[0] as [
      { body: { tableNumber?: string; table_token?: string; service_type?: string } },
    ];
    expect(body.tableNumber).toBe('TER-1');
    expect(body.table_token).toBe('abcdefghijklmnopqrstuv');
    expect(body.service_type).toBe('dine_in');
  });

  // D5: une table sans jeton (choisie a la main, QR imprime avant la signature)
  // ne part pas sur place, et le panier ne bascule PAS a emporter tout seul.
  it('table sans jeton: rien ne part, la table est gardee, le convive choisit', async () => {
    saveScannedTable('resto', 'TER-1');
    render(<CartPage />);
    fireEvent.click(screen.getByText('confirmOrder'));
    await waitFor(() => expect(screen.getByText('tableQrNeeded')).toBeInTheDocument());
    expect(submitOrder).not.toHaveBeenCalled();
    expect(readScannedTable('resto')).toBe('TER-1');

    // Choix explicite: a emporter.
    fireEvent.click(screen.getByText('orderTakeawayInstead'));
    expect(readScannedTable('resto')).toBeNull();
    fireEvent.click(screen.getByText('confirmOrder'));
    await waitFor(() => expect(submitOrder).toHaveBeenCalledTimes(1));
    const [{ body }] = submitOrder.mock.calls[0] as [{ body: { service_type?: string } }];
    expect(body.service_type).toBe('takeaway');
  });

  it('refus du serveur (QR a reimprimer): la table n est pas effacee en silence', async () => {
    saveScannedTable('resto', 'TER-1', 'abcdefghijklmnopqrstuv');
    submitOrder.mockResolvedValue({
      status: 'rejected',
      error: 'qr',
      code: 'TABLE_TOKEN_INVALID',
    });
    render(<CartPage />);
    fireEvent.click(screen.getByText('confirmOrder'));
    await waitFor(() => expect(screen.getByText('orderTakeawayInstead')).toBeInTheDocument());
    expect(readScannedTable('resto')).toBe('TER-1');
  });

  it('no scanned table: the order goes out without one', async () => {
    render(<CartPage />);
    fireEvent.click(screen.getByText('confirmOrder'));
    await waitFor(() => expect(submitOrder).toHaveBeenCalledTimes(1));
    const [{ body }] = submitOrder.mock.calls[0] as [{ body: { tableNumber?: string } }];
    expect(body.tableNumber).toBeUndefined();
  });

  // Reseau coupe: aucune page ne peut se charger, le panier montre l'attente
  // lui-meme puis bascule quand la preuve d'arrivee est ecrite.
  it('commande mise en file: attente affichee sans naviguer, puis bascule a l arrivee', async () => {
    submitOrder.mockImplementation(async () => {
      cartState.empty = true; // clearCart
      return { status: 'queued' };
    });
    window.history.replaceState({ __appDepth: 2 }, '');
    const replaceState = vi.spyOn(window.history, 'replaceState');
    render(<CartPage />);
    fireEvent.click(screen.getByText('confirmOrder'));
    await screen.findByText('orderQueuedTitle');
    expect(screen.queryByText('emptyCart')).toBeNull();
    expect(push).not.toHaveBeenCalled();
    const [{ clientRequestId }] = submitOrder.mock.calls[0] as [{ clientRequestId: string }];
    expect(replaceState.mock.calls.at(-1)?.[2]).toContain(
      `/order-confirmed?queued=1&ref=${clientRequestId}`,
    );
    // Le bouton retour garde sa profondeur.
    expect(replaceState.mock.calls.at(-1)?.[0]).toEqual({ __appDepth: 2 });
    window.history.replaceState(null, '', '/');

    localStorage.setItem(
      'attabl_queued_outcomes',
      JSON.stringify([{ ref: clientRequestId, orderId: 'o9' }]),
    );
    await waitFor(() => expect(replace).toHaveBeenCalled(), { timeout: 3000 });
    expect(replace.mock.calls[0][0]).toContain('/order-confirmed?orderId=o9');
  });

  it('retour arriere sur l attente: l ecran revient, puis l onglet Panier rouvre le panier', async () => {
    cartState.empty = true;
    path.value = '/sites/resto/order-confirmed';
    window.history.replaceState(null, '', '/sites/resto/order-confirmed?queued=1&ref=r7&check=1');
    try {
      const { rerender } = render(<CartPage />);
      expect(screen.getByText('orderCheckingTitle')).toBeInTheDocument();
      expect(screen.queryByText('emptyCart')).toBeNull();
      path.value = '/sites/resto/cart';
      rerender(<CartPage />);
      expect(await screen.findByText('emptyCart')).toBeInTheDocument();
      expect(screen.queryByText('orderCheckingTitle')).toBeNull();
    } finally {
      path.value = '/sites/resto/cart';
      window.history.replaceState(null, '', '/');
    }
  });

  // Fin d'essai (decision produit du 2026-11-09): la carte reste visible, la
  // commande est en pause. Le panier ne doit offrir aucun envoi, ni pre-valider.
  it('commandes en pause: aucun bouton d envoi, aucune requete', async () => {
    tenantCtx.orderingPaused = true;
    render(<CartPage />);

    expect(screen.getByText('orderingPaused')).toBeInTheDocument();
    expect(screen.queryByText('confirmOrder')).toBeNull();
    await new Promise((r) => setTimeout(r, 700));
    expect(fetch).not.toHaveBeenCalled();
    expect(submitOrder).not.toHaveBeenCalled();
  });

  // Panier vide pendant la pause: l'ecran vide invitait a "ajouter quelques
  // plats", ce qui contredit la pause (constate en demo locale le 2026-11-09).
  it('commandes en pause, panier vide: la pause prime sur l invitation a commander', () => {
    tenantCtx.orderingPaused = true;
    cartState.empty = true;
    render(<CartPage />);

    expect(screen.getByText('orderingPaused')).toBeInTheDocument();
    expect(screen.queryByText('emptyCartDesc')).toBeNull();
  });

  // Le serveur rend la commande deja creee sous un identifiant connu, sans
  // relire le corps : un panier change ne doit jamais le reprendre.
  describe('identifiant anti-doublon, dans la meme visite du panier', () => {
    const confirm = async () => {
      const sent = submitOrder.mock.calls.length;
      await waitFor(() => expect(screen.getByText('confirmOrder').closest('button')).toBeEnabled());
      fireEvent.click(screen.getByText('confirmOrder'));
      await waitFor(() => expect(submitOrder).toHaveBeenCalledTimes(sent + 1));
      return (submitOrder.mock.calls[sent][0] as { clientRequestId: string }).clientRequestId;
    };

    it('envoi rate puis meme panier : meme identifiant', async () => {
      submitOrder.mockResolvedValue({ status: 'failed', error: 'network' });
      render(<CartPage />);
      const first = await confirm();
      expect(await confirm()).toBe(first);
    });

    it('envoi rate puis plat ajoute : identifiant neuf', async () => {
      submitOrder.mockResolvedValue({ status: 'failed', error: 'network' });
      const { rerender } = render(<CartPage />);
      const first = await confirm();
      cartState.quantity = 2;
      rerender(<CartPage />);
      expect(await confirm()).not.toBe(first);
    });

    it('succes puis meme panier : identifiant neuf', async () => {
      render(<CartPage />);
      const first = await confirm();
      expect(await confirm()).not.toBe(first);
    });
  });

  // Wi-Fi d'une salle: tous les clients partagent la limite des apercus.
  describe('refus de l apercu', () => {
    const apercu = (status: number, corps: unknown) =>
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify(corps), { status })),
      );

    it('limite de debit (429): la commande part quand meme', async () => {
      apercu(429, { error: 'trop' });
      render(<CartPage />);
      fireEvent.click(screen.getByText('confirmOrder'));
      await waitFor(() => expect(submitOrder).toHaveBeenCalledTimes(1));
      expect(screen.queryByText('trop')).toBeNull();
    });

    it('429 a l apercu puis refus a la creation: le message s affiche', async () => {
      apercu(429, { error: 'trop' });
      submitOrder.mockResolvedValue({
        status: 'rejected',
        error: 'refus creation',
        details: ['Poulet n est plus disponible'],
      });
      render(<CartPage />);
      fireEvent.click(screen.getByText('confirmOrder'));
      expect(await screen.findByText('refus creation')).toBeInTheDocument();
      expect(screen.getByText(/Poulet n est plus disponible/)).toBeInTheDocument();
    });

    it.each([
      ['donnees invalides (400)', 400, { error: 'invalide' }, 'invalide'],
      ['article retire de la carte', 200, { valid: false }, 'cartStaleItems'],
    ])('%s: rien ne part, le message s affiche', async (_nom, status, corps, message) => {
      apercu(status, corps);
      render(<CartPage />);
      fireEvent.click(screen.getByText('confirmOrder'));
      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(submitOrder).not.toHaveBeenCalled();
    });

    it('chaque apercu du panier porte l identifiant de l appareil', async () => {
      render(<CartPage />);
      await waitFor(() => expect(fetch).toHaveBeenCalled(), { timeout: 2000 });
      const [, init] = vi.mocked(fetch).mock.calls[0];
      expect(JSON.parse(String(init?.body)).device_id).toBe(
        localStorage.getItem('attabl_device_id'),
      );
      expect(localStorage.getItem('attabl_device_id')).toBeTruthy();
    });
  });
});
