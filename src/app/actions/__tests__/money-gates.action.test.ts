import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ServiceError } from '@/services/errors';
import { MERCHANT_ONLY_MESSAGE } from '@/lib/payments/methods';
import { PAYMENT_REFERENCE_REQUIRED_MESSAGE } from '@/lib/validations/payment-reference.schema';

/**
 * Decision du proprietaire (2026-11-09):
 *   - le serveur prend les commandes et les fait avancer, sans toucher a l'argent;
 *   - le chef garde la cuisine, sans toucher a l'argent;
 *   - le caissier encaisse.
 *
 * Mesure avant correction: un chef avait enregistre un paiement par
 * `/api/orders/mutations` type 'pay' (actionMarkOrderPaid ne demandait qu'un
 * droit de service, que le chef detient), et pouvait mettre une note sur une
 * ardoise ou annuler une commande impayee.
 *
 * Ces tests passent par la VRAIE resolution de permissions
 * (getAuthenticatedUserForTenant -> resolveMemberLevels -> POSTE_MATRIX):
 * seul le client Supabase est simule. Un test qui simulerait la garde elle-meme
 * ne pourrait que confirmer ce qu'on lui dit.
 */

// actions/orders.ts reaches push.service (server-only) via order-ready.service.
vi.mock('server-only', () => ({}));
// Collected, not run: only the stock test below runs them, to see what a
// refund schedules after its response.
const scheduled: (() => unknown)[] = [];
vi.mock('next/server', async (importActual) => ({
  ...(await importActual<typeof import('next/server')>()),
  after: (cb: () => unknown) => {
    scheduled.push(cb);
  },
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next-intl/server', () => ({
  // `orderRefusals` rend le vrai texte francais : c'est lui que ces essais verifient.
  getTranslations: async (namespace: string) => {
    const { default: fr } = await import('@/messages/fr-FR.json');
    const refusals: Record<string, string> = fr.orderRefusals;
    return (key: string) => (namespace === 'orderRefusals' ? refusals[key] : `traduit:${key}`);
  },
}));
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

const TENANT_ID = '22222222-2222-4222-a222-222222222222';
const ORDER_ID = '33333333-3333-4333-a333-333333333333';
const ACCOUNT_ID = '44444444-4444-4444-a444-444444444444';
// Lot 2: l'ecran cuisine envoie cet identifiant, jamais `orders.id`.
const KITCHEN_ID = '55555555-5555-4555-a555-555555555555';

// Membre courant: poste et reglage par personne, modifiables par test.
const member: { poste: string; custom: Record<string, boolean> | null } = {
  poste: 'chef',
  custom: null,
};

// Plan du restaurant, modifiable par test (garde des pourboires).
const tenantPlan = { value: 'business' };

function chain(table: string) {
  const c: Record<string, unknown> = {};
  let selected = '';
  for (const m of ['eq', 'is', 'in', 'neq', 'order', 'limit', 'or']) c[m] = vi.fn(() => c);
  c.select = vi.fn((cols?: string) => {
    selected = cols ?? '';
    return c;
  });
  // Seule la resolution de la cible de cuisine (`id, kitchen_id`) trouve la
  // commande: les controles propres aux actions ne la trouvent pas.
  const rowOf = () =>
    table === 'orders' && selected === 'id, kitchen_id'
      ? { id: ORDER_ID, kitchen_id: KITCHEN_ID }
      : staticRow;
  const staticRow =
    table === 'admin_users'
      ? {
          id: 'admin-1',
          tenant_id: TENANT_ID,
          postes: [member.poste],
          permission_overrides: member.custom,
        }
      : table === 'tenants'
        ? {
            subscription_plan: tenantPlan.value,
            subscription_status: 'active',
            trial_ends_at: null,
            is_active: true,
            suspended_at: null,
          }
        : null;
  // Reglages du restaurant par poste (poste_permissions): aucun, la matrice decide.
  if (table === 'poste_permissions') {
    c.then = (ok: (v: { data: never[]; error: null }) => unknown) => ok({ data: [], error: null });
  }
  c.single = vi.fn(async () => {
    const row = rowOf();
    return { data: row, error: row ? null : { message: 'none' } };
  });
  c.maybeSingle = vi.fn(async () => ({ data: rowOf(), error: null }));
  return c;
}

const fakeSupabase = {
  auth: { getUser: vi.fn(async () => ({ data: { user: { id: 'u-1', email: 'x@y.z' } } })) },
  from: vi.fn((table: string) => chain(table)),
};
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => fakeSupabase) }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn(() => fakeSupabase) }));

const mockMarkPaid = vi.fn();
const mockCancelOrder = vi.fn();
const mockUpdateStatus = vi.fn();
vi.mock('@/services/order.service', () => ({
  createOrderService: vi.fn(() => ({
    markPaid: mockMarkPaid,
    cancelOrder: mockCancelOrder,
    updateStatus: mockUpdateStatus,
  })),
}));

vi.mock('@/services/coupon.service', () => ({
  createCouponService: vi.fn(() => ({
    releaseForCancelledOrder: vi.fn().mockResolvedValue(false),
  })),
}));

const mockRecordTender = vi.fn();
const mockGetSummary = vi.fn();
const mockRefund = vi.fn();
const mockComp = vi.fn();
vi.mock('@/services/payment.service', () => ({
  createPaymentService: vi.fn(() => ({
    recordTender: mockRecordTender,
    getSummary: mockGetSummary,
    refund: mockRefund,
    compOrder: mockComp,
  })),
}));

const mockAttach = vi.fn();
const mockCreateAccount = vi.fn();
vi.mock('@/services/order-annotation.service', () => ({
  createOrderAnnotationService: vi.fn(() => ({
    attachOrderToHouseAccount: mockAttach,
    createHouseAccount: mockCreateAccount,
  })),
}));

const mockSettle = vi.fn();
vi.mock('@/services/house-account-settlement.service', () => ({
  createHouseAccountSettlementService: vi.fn(() => ({ settle: mockSettle })),
}));
vi.mock('@/services/audit.service', () => ({ createAuditService: () => ({ log: vi.fn() }) }));
const mockRestockOrder = vi.fn();
const mockDestockOrder = vi.fn();
vi.mock('@/services/inventory.service', () => ({
  createInventoryService: vi.fn(() => ({
    restockOrder: mockRestockOrder,
    destockOrder: mockDestockOrder,
  })),
}));

beforeEach(() => {
  vi.clearAllMocks();
  member.poste = 'chef';
  member.custom = null;
  tenantPlan.value = 'business';
  mockMarkPaid.mockResolvedValue({ paid: true });
  mockRecordTender.mockResolvedValue({ paymentStatus: 'paid', net: 100, due: 0 });
  mockGetSummary.mockResolvedValue({ paymentStatus: 'pending', due: 100, net: 0 });
  mockRefund.mockResolvedValue({ paymentStatus: 'refunded' });
  mockComp.mockResolvedValue({ comped: false, summary: { paymentStatus: 'comp' } });
  mockCreateAccount.mockResolvedValue({ id: ACCOUNT_ID });
  mockSettle.mockResolvedValue(undefined);
});

const OVERRIDE_ID = '66666666-6666-4666-a666-666666666666';
const NEEDS_OVERRIDE = 'traduit:overrideRequired';

describe('argent: chef refuse, serveur mobile money seulement, caissier accepte', () => {
  it('le chef ne marque PAS une commande payee', async () => {
    member.poste = 'chef';
    const { actionMarkOrderPaid } = await import('@/app/actions/orders');
    const res = await actionMarkOrderPaid(TENANT_ID, ORDER_ID, 'cash');
    expect(res.error).toBe('Permissions insuffisantes');
    expect(mockMarkPaid).not.toHaveBeenCalled();
  });

  // Lot 3 (F.4) : le serveur ("Encaisser" borne) encaisse le mobile money
  // declare seulement. Especes et carte refusees AVANT le service.
  it.each(['cash', 'card'])('le serveur n encaisse PAS en %s', async (method) => {
    member.poste = 'waiter';
    const { actionMarkOrderPaid } = await import('@/app/actions/orders');
    const res = await actionMarkOrderPaid(TENANT_ID, ORDER_ID, method);
    expect(res.error).toBe(MERCHANT_ONLY_MESSAGE);
    expect(mockMarkPaid).not.toHaveBeenCalled();
  });

  it.each(['wave', 'orange_money', 'moov_money', 'mtn_momo', 'free_money'])(
    'temoin : le serveur encaisse en %s, avec la reference de la transaction',
    async (method) => {
      member.poste = 'waiter';
      const { actionMarkOrderPaid } = await import('@/app/actions/orders');
      const res = await actionMarkOrderPaid(
        TENANT_ID,
        ORDER_ID,
        method,
        undefined,
        undefined,
        ' MP-0001 ',
      );
      expect(res.success).toBe(true);
      expect(mockMarkPaid).toHaveBeenCalledWith(
        ORDER_ID,
        TENANT_ID,
        expect.objectContaining({ method, reference: 'MP-0001' }),
      );
    },
  );

  // Ordre 2026-12-05 : sans reference, le mobile money est refuse APRES les
  // droits (un poste sans droit recoit d'abord le refus de droit, ci-dessus).
  it('le serveur en Wave sans reference : refuse, rien n est encaisse', async () => {
    member.poste = 'waiter';
    const { actionMarkOrderPaid } = await import('@/app/actions/orders');
    const res = await actionMarkOrderPaid(TENANT_ID, ORDER_ID, 'wave');
    expect(res.error).toBe(PAYMENT_REFERENCE_REQUIRED_MESSAGE);
    expect(mockMarkPaid).not.toHaveBeenCalled();
  });

  it('le caissier marque une commande payee', async () => {
    member.poste = 'cashier';
    const { actionMarkOrderPaid } = await import('@/app/actions/orders');
    const res = await actionMarkOrderPaid(TENANT_ID, ORDER_ID, 'cash');
    expect(res.success).toBe(true);
    expect(mockMarkPaid).toHaveBeenCalled();
  });

  it('le chef n inscrit PAS de tender', async () => {
    member.poste = 'chef';
    const { actionRecordTender } = await import('@/app/actions/orders');
    const res = await actionRecordTender(TENANT_ID, ORDER_ID, 100, 'cash');
    expect(res.error).toBe('Permissions insuffisantes');
    expect(mockRecordTender).not.toHaveBeenCalled();
  });

  it('le serveur n inscrit PAS de tender en especes, mais en Wave oui', async () => {
    member.poste = 'waiter';
    const { actionRecordTender } = await import('@/app/actions/orders');
    expect((await actionRecordTender(TENANT_ID, ORDER_ID, 100, 'cash')).error).toBe(
      MERCHANT_ONLY_MESSAGE,
    );
    expect(mockRecordTender).not.toHaveBeenCalled();
    expect((await actionRecordTender(TENANT_ID, ORDER_ID, 100, 'wave')).error).toBe(
      PAYMENT_REFERENCE_REQUIRED_MESSAGE,
    );
    expect(mockRecordTender).not.toHaveBeenCalled();
    expect(
      (await actionRecordTender(TENANT_ID, ORDER_ID, 100, 'wave', undefined, 'WAVE-0001')).success,
    ).toBe(true);
    expect(mockRecordTender).toHaveBeenCalledWith(
      ORDER_ID,
      TENANT_ID,
      expect.objectContaining({ method: 'wave', reference: 'WAVE-0001' }),
    );
  });

  it('le caissier inscrit un tender', async () => {
    member.poste = 'cashier';
    const { actionRecordTender } = await import('@/app/actions/orders');
    const res = await actionRecordTender(TENANT_ID, ORDER_ID, 100, 'cash');
    expect(res.success).toBe(true);
  });

  it.each(['chef', 'waiter'])('%s ne met PAS une note sur une ardoise', async (poste) => {
    member.poste = poste;
    const { actionAttachOrderToHouseAccount } = await import('@/app/actions/house-accounts');
    const res = await actionAttachOrderToHouseAccount(TENANT_ID, ORDER_ID, ACCOUNT_ID);
    expect(res.error).toBe('Permissions insuffisantes');
    expect(mockAttach).not.toHaveBeenCalled();
  });

  it('le proprietaire peut retirer orders.pay a un caissier, et la garde le suit', async () => {
    member.poste = 'cashier';
    member.custom = { 'orders.pay': false };
    const { actionMarkOrderPaid } = await import('@/app/actions/orders');
    const res = await actionMarkOrderPaid(TENANT_ID, ORDER_ID, 'cash');
    expect(res.error).toBe('Permissions insuffisantes');
  });
});

describe('statut: avancer oui, annuler non, pour le serveur et le chef', () => {
  // Lot 2: un membre qui ecrit la table (orders.take) garde le chemin d'avant;
  // le chef, qui ne l'ecrit pas, est traduit et passe par la vue de cuisine.
  it.each([
    ['waiter', ORDER_ID, 'orders'],
    ['chef', KITCHEN_ID, 'kitchen_orders'],
  ])('%s fait avancer une commande (servie)', async (poste, ecrit, relation) => {
    member.poste = poste;
    const { actionUpdateOrderStatus } = await import('@/app/actions/orders');
    const res = await actionUpdateOrderStatus(TENANT_ID, ORDER_ID, 'delivered');
    expect(res.success).toBe(true);
    expect(mockUpdateStatus).toHaveBeenCalledWith(ecrit, TENANT_ID, 'delivered', relation);
  });

  // Audit de conformite M2 (cahier des charges, section 5): "en preparation" et
  // "pret" sont des gestes de cuisine. Le serveur et le caissier, qui ont
  // `orders.take` mais pas `kitchen.track`, ne les posent plus.
  it.each([
    ['waiter', 'preparing'],
    ['waiter', 'ready'],
    ['cashier', 'preparing'],
    ['cashier', 'ready'],
  ])('%s ne passe PAS une commande a "%s" (statut de cuisine)', async (poste, status) => {
    member.poste = poste;
    const { actionUpdateOrderStatus } = await import('@/app/actions/orders');
    const res = await actionUpdateOrderStatus(TENANT_ID, ORDER_ID, status);
    expect(res.error).toBe('Permissions insuffisantes');
    expect(mockUpdateStatus).not.toHaveBeenCalled();
  });

  // Lot 2: cuisinier et chef n'ecrivent pas la table `orders` (pas d'orders.take):
  // vue de cuisine. Le barman, qui l'a, garde le chemin d'avant (temoin inverse).
  it.each([
    ['cook', KITCHEN_ID, 'kitchen_orders'],
    ['chef', KITCHEN_ID, 'kitchen_orders'],
    ['bartender', ORDER_ID, 'orders'],
  ])(
    'temoin: %s passe une commande a "preparing" (kitchen.track)',
    async (poste, ecrit, relation) => {
      member.poste = poste;
      const { actionUpdateOrderStatus } = await import('@/app/actions/orders');
      const res = await actionUpdateOrderStatus(TENANT_ID, ORDER_ID, 'preparing');
      expect(res.success).toBe(true);
      expect(mockUpdateStatus).toHaveBeenCalledWith(ecrit, TENANT_ID, 'preparing', relation);
    },
  );

  it('un serveur a qui le proprietaire donne kitchen.track pose "ready"', async () => {
    member.poste = 'waiter';
    member.custom = { 'kitchen.track': true };
    const { actionUpdateOrderStatus } = await import('@/app/actions/orders');
    expect((await actionUpdateOrderStatus(TENANT_ID, ORDER_ID, 'ready')).success).toBe(true);
  });

  // Meme regle pour le statut d'une LIGNE de commande.
  it.each(['waiter', 'cashier'])('%s ne passe PAS une ligne a "ready"', async (poste) => {
    member.poste = poste;
    const { actionUpdateItemStatus } = await import('@/app/actions/orders');
    const res = await actionUpdateItemStatus(TENANT_ID, ORDER_ID, [ORDER_ID], 'ready');
    expect(res.error).toBe('Permissions insuffisantes');
  });

  it('temoin: le cuisinier passe la garde pour une ligne "ready", le serveur pour "served"', async () => {
    const { actionUpdateItemStatus } = await import('@/app/actions/orders');
    // La base simulee ne rend aucune commande: l'action va donc PLUS LOIN que la
    // garde et repond "introuvable", jamais "Permissions insuffisantes".
    member.poste = 'cook';
    expect((await actionUpdateItemStatus(TENANT_ID, ORDER_ID, [ORDER_ID], 'ready')).error).toBe(
      'Commande introuvable',
    );
    member.poste = 'waiter';
    expect((await actionUpdateItemStatus(TENANT_ID, ORDER_ID, [ORDER_ID], 'served')).error).toBe(
      'Commande introuvable',
    );
  });

  it('le chef n annule PAS une commande (pas de droit Annuler)', async () => {
    member.poste = 'chef';
    const { actionUpdateOrderStatus } = await import('@/app/actions/orders');
    const res = await actionUpdateOrderStatus(TENANT_ID, ORDER_ID, 'cancelled');
    expect(res.error).toBe('Permissions insuffisantes');
    expect(mockCancelOrder).not.toHaveBeenCalled();
  });

  // Lot 3 : "Annuler" borne (serveur, caissier) = code d'un responsable.
  it.each(['waiter', 'cashier'])('%s sans code : validation demandee', async (poste) => {
    member.poste = poste;
    const { actionUpdateOrderStatus } = await import('@/app/actions/orders');
    const res = await actionUpdateOrderStatus(TENANT_ID, ORDER_ID, 'cancelled');
    expect(res.error).toBe(NEEDS_OVERRIDE);
    expect(mockCancelOrder).not.toHaveBeenCalled();
  });

  it.each(['waiter', 'cashier'])('%s avec un code : l autorisation va a la base', async (poste) => {
    member.poste = poste;
    mockCancelOrder.mockResolvedValue(true);
    const { actionUpdateOrderStatus } = await import('@/app/actions/orders');
    const res = await actionUpdateOrderStatus(TENANT_ID, ORDER_ID, 'cancelled', OVERRIDE_ID);
    expect(res.success).toBe(true);
    expect(mockCancelOrder).toHaveBeenCalledWith(ORDER_ID, TENANT_ID, OVERRIDE_ID);
  });

  it('temoin : le gerant annule sans code', async () => {
    member.poste = 'manager';
    mockCancelOrder.mockResolvedValue(true);
    const { actionUpdateOrderStatus } = await import('@/app/actions/orders');
    const res = await actionUpdateOrderStatus(TENANT_ID, ORDER_ID, 'cancelled');
    expect(res.success).toBe(true);
    expect(mockCancelOrder).toHaveBeenCalledWith(ORDER_ID, TENANT_ID, undefined);
  });

  it('un acompte au registre refuse au caissier: message traduit, pas le texte brut', async () => {
    member.poste = 'cashier';
    mockCancelOrder.mockRejectedValueOnce(
      new ServiceError('texte brut', 'CONFLICT', { reason: 'cancel_needs_money_authority' }),
    );
    const { actionUpdateOrderStatus } = await import('@/app/actions/orders');
    const res = await actionUpdateOrderStatus(TENANT_ID, ORDER_ID, 'cancelled', OVERRIDE_ID);
    expect(res.error).toBe('traduit:cancelNeedsMoneyAuthority');
  });
});

describe('lecture du reglement: voir les commandes suffit (ORDERS_VIEW)', () => {
  // Lot 2: ORDERS_VIEW = orders.take, orders.pay ou reports.money. Un cuisinier
  // (kitchen.track seul) n'ouvre plus le detail de paiement; le serveur, si.
  it('un cuisinier (kitchen.track, sans orders.take) ne lit PAS le detail de paiement', async () => {
    member.poste = 'cook';
    const { actionGetPaymentSummary } = await import('@/app/actions/orders');
    const res = await actionGetPaymentSummary(TENANT_ID, ORDER_ID);
    expect(res.error).toBe('Permissions insuffisantes');
    expect(res.summary).toBeUndefined();
    expect(mockGetSummary).not.toHaveBeenCalled();
  });

  it('temoin: un serveur (orders.take) lit le detail de paiement', async () => {
    member.poste = 'waiter';
    const { actionGetPaymentSummary } = await import('@/app/actions/orders');
    const res = await actionGetPaymentSummary(TENANT_ID, ORDER_ID);
    expect(res.error).toBeUndefined();
    expect(res.summary).toBeDefined();
  });

  it('temoin: un serveur a qui l on retire orders.take ne lit plus rien', async () => {
    member.poste = 'waiter';
    member.custom = { 'orders.take': false };
    const { actionGetPaymentSummary } = await import('@/app/actions/orders');
    const res = await actionGetPaymentSummary(TENANT_ID, ORDER_ID);
    expect(res.error).toBe('Permissions insuffisantes');
    expect(res.summary).toBeUndefined();
  });
});

/**
 * Lot 3 : rembourser et offrir sont juges ACTE PAR ACTE. Entier : sans code.
 * Borne (caissier) : avec le code d'un responsable, transmis au service.
 * Aucun droit (serveur pour rembourser) : refuse, meme avec un code.
 */
describe('lot 3 : rembourser et offrir, acte par acte', () => {
  it('rembourser : le gerant sans code', async () => {
    member.poste = 'manager';
    const { actionRefundOrder } = await import('@/app/actions/orders');
    expect((await actionRefundOrder(TENANT_ID, ORDER_ID, 100, 'cash')).success).toBe(true);
    expect(mockRefund).toHaveBeenCalledWith(
      ORDER_ID,
      TENANT_ID,
      expect.objectContaining({ overrideId: undefined }),
    );
  });

  it('cas 13 du stock : un remboursement ne touche jamais au stock', async () => {
    member.poste = 'manager';
    scheduled.length = 0;
    const { actionRefundOrder } = await import('@/app/actions/orders');
    expect((await actionRefundOrder(TENANT_ID, ORDER_ID, 100, 'cash')).success).toBe(true);
    await Promise.all(scheduled.splice(0).map((cb) => cb()));
    // Le plat a ete servi et mange : rendre l'argent ne rend pas les ingredients.
    expect(mockRestockOrder).not.toHaveBeenCalled();
    expect(mockDestockOrder).not.toHaveBeenCalled();
  });

  it('rembourser : le caissier sans code est renvoye vers la validation', async () => {
    member.poste = 'cashier';
    const { actionRefundOrder } = await import('@/app/actions/orders');
    const res = await actionRefundOrder(TENANT_ID, ORDER_ID, 100, 'cash');
    expect(res.error).toBe(NEEDS_OVERRIDE);
    expect(mockRefund).not.toHaveBeenCalled();
  });

  it('rembourser : le caissier avec un code transmet l autorisation', async () => {
    member.poste = 'cashier';
    const { actionRefundOrder } = await import('@/app/actions/orders');
    const res = await actionRefundOrder(TENANT_ID, ORDER_ID, 100, 'cash', undefined, OVERRIDE_ID);
    expect(res.success).toBe(true);
    expect(mockRefund).toHaveBeenCalledWith(
      ORDER_ID,
      TENANT_ID,
      expect.objectContaining({ overrideId: OVERRIDE_ID }),
    );
  });

  it('rembourser : le serveur est refuse meme avec un code (droit Non)', async () => {
    member.poste = 'waiter';
    const { actionRefundOrder } = await import('@/app/actions/orders');
    const res = await actionRefundOrder(TENANT_ID, ORDER_ID, 100, 'cash', undefined, OVERRIDE_ID);
    expect(res.error).toBe('Permissions insuffisantes');
    expect(mockRefund).not.toHaveBeenCalled();
  });

  it('rembourser : "Rembourser" seul en entier suffit (plus les quatre droits)', async () => {
    member.poste = 'cashier';
    member.custom = { 'orders.refund': true };
    const { actionRefundOrder } = await import('@/app/actions/orders');
    expect((await actionRefundOrder(TENANT_ID, ORDER_ID, 100, 'cash')).success).toBe(true);
  });

  it('offrir : le caissier sans code est renvoye vers la validation', async () => {
    member.poste = 'cashier';
    const { actionCompOrder } = await import('@/app/actions/orders');
    const res = await actionCompOrder(TENANT_ID, ORDER_ID, 'cadeau maison');
    expect(res.error).toBe(NEEDS_OVERRIDE);
    expect(mockComp).not.toHaveBeenCalled();
  });

  it('offrir : le serveur avec un code transmet l autorisation', async () => {
    member.poste = 'waiter';
    const { actionCompOrder } = await import('@/app/actions/orders');
    const res = await actionCompOrder(TENANT_ID, ORDER_ID, 'cadeau maison', OVERRIDE_ID);
    expect(res.success).toBe(true);
    expect(mockComp).toHaveBeenCalledWith(
      ORDER_ID,
      TENANT_ID,
      expect.objectContaining({ overrideId: OVERRIDE_ID }),
    );
  });

  it('offrir : le chef est refuse (pas de droit Remise)', async () => {
    member.poste = 'chef';
    const { actionCompOrder } = await import('@/app/actions/orders');
    const res = await actionCompOrder(TENANT_ID, ORDER_ID, 'cadeau maison', OVERRIDE_ID);
    expect(res.error).toBe('Permissions insuffisantes');
  });

  it('offrir : le gerant sans code', async () => {
    member.poste = 'manager';
    const { actionCompOrder } = await import('@/app/actions/orders');
    expect((await actionCompOrder(TENANT_ID, ORDER_ID, 'cadeau maison')).success).toBe(true);
  });
});

/**
 * Autorite d'argent (MONEY_PERMISSIONS), gardee pour les ARDOISES : creer et
 * solder une ardoise exigent les QUATRE droits ensemble, comme la base.
 */
describe('autorite d argent: les quatre droits ensemble (ardoises)', () => {
  type Appel = () => Promise<{ error?: string; success?: boolean }>;
  const actions: Array<[string, Appel, () => unknown]> = [
    [
      'creer une ardoise',
      async () =>
        (await import('@/app/actions/house-accounts')).actionCreateHouseAccount(
          TENANT_ID,
          'Client',
        ),
      () => mockCreateAccount,
    ],
    [
      'solder une ardoise',
      async () =>
        (await import('@/app/actions/house-accounts')).actionSettleHouseAccount(
          TENANT_ID,
          ACCOUNT_ID,
          'cash',
        ),
      () => mockSettle,
    ],
  ];

  describe.each(actions)('%s', (_nom, appel, service) => {
    it('gerant: accepte, le service est atteint', async () => {
      member.poste = 'manager';
      const res = await appel();
      expect(res.success).toBe(true);
      expect(service()).toHaveBeenCalledTimes(1);
    });

    it('caissier: refuse, le service n est jamais atteint', async () => {
      member.poste = 'cashier';
      const res = await appel();
      expect(res.error).toBe('Permissions insuffisantes');
      expect(service()).not.toHaveBeenCalled();
    });

    it.each(['orders.refund', 'orders.cancel', 'orders.discount'])(
      'caissier avec %s seul en plus: refuse',
      async (code) => {
        member.poste = 'cashier';
        member.custom = { [code]: true };
        const res = await appel();
        expect(res.error).toBe('Permissions insuffisantes');
        expect(service()).not.toHaveBeenCalled();
      },
    );

    it('caissier avec les quatre droits: accepte', async () => {
      member.poste = 'cashier';
      member.custom = {
        'orders.pay': true,
        'orders.refund': true,
        'orders.cancel': true,
        'orders.discount': true,
      };
      const res = await appel();
      expect(res.success).toBe(true);
      expect(service()).toHaveBeenCalledTimes(1);
    });
  });
});

/**
 * Constat E (audit pourboires 2026-11-20): aucun test ne verifiait, au niveau
 * de l'action, le refus du pourboire selon le plan. Les pourboires sont Pro et
 * plus (canAccessTips). Le temoin positif (Pro accepte) prouve que le refus
 * vient bien du plan, pas d'une autre garde.
 */
describe('pourboire a l encaissement: refuse au plan Starter', () => {
  it('Starter: un pourboire est refuse et rien n est encaisse', async () => {
    member.poste = 'cashier';
    tenantPlan.value = 'starter';
    const { actionMarkOrderPaid } = await import('@/app/actions/orders');
    const res = await actionMarkOrderPaid(TENANT_ID, ORDER_ID, 'cash', 500);
    expect(res.error).toBe('Les pourboires ne sont pas inclus dans votre offre.');
    expect(mockMarkPaid).not.toHaveBeenCalled();
  });

  it('Starter: sans pourboire, l encaissement passe', async () => {
    member.poste = 'cashier';
    tenantPlan.value = 'starter';
    const { actionMarkOrderPaid } = await import('@/app/actions/orders');
    const res = await actionMarkOrderPaid(TENANT_ID, ORDER_ID, 'cash');
    expect(res.success).toBe(true);
  });

  it('Pro: le meme pourboire est accepte', async () => {
    member.poste = 'cashier';
    tenantPlan.value = 'pro';
    const { actionMarkOrderPaid } = await import('@/app/actions/orders');
    const res = await actionMarkOrderPaid(TENANT_ID, ORDER_ID, 'cash', 500);
    expect(res.success).toBe(true);
    expect(mockMarkPaid).toHaveBeenCalledWith(
      ORDER_ID,
      TENANT_ID,
      expect.objectContaining({ method: 'cash', tipAmount: 500 }),
    );
  });

  // Constat F, premiere barriere: un pourboire non entier ou demesure est
  // refuse avant tout acces a la base (le plafond exact est dans markPaid).
  // Contre-verification du 2026-11-21: le moyen etait un texte libre, refuse
  // seulement par la base (23514). Meme liste que la contrainte maintenant.
  it('refuse un moyen de paiement inconnu avant tout acces a la base', async () => {
    member.poste = 'cashier';
    const { actionMarkOrderPaid } = await import('@/app/actions/orders');
    const res = await actionMarkOrderPaid(TENANT_ID, ORDER_ID, 'bitcoin');
    expect(res.error).toBe('Donnees invalides');
    expect(mockMarkPaid).not.toHaveBeenCalled();
  });

  it.each([12.5, 100_000_001])('refuse un pourboire invalide (%s)', async (tip) => {
    member.poste = 'cashier';
    tenantPlan.value = 'pro';
    const { actionMarkOrderPaid } = await import('@/app/actions/orders');
    const res = await actionMarkOrderPaid(TENANT_ID, ORDER_ID, 'cash', tip);
    expect(res.error).toBe('Donnees invalides');
    expect(mockMarkPaid).not.toHaveBeenCalled();
  });
});
