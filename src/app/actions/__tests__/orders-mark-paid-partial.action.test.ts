import { describe, it, expect, vi, beforeEach } from 'vitest';

// Revue L011 (A2): encaisser depuis la caisse une commande `partial` (acompte
// deja pris) repondait `paid: false`, lu "deja reglee" par la caisse, sans
// jamais encaisser le solde. L'action doit encaisser le solde au registre, et
// ce SANS appeler markPaid: selon sa version (PR #446), markPaid repond
// "deja reglee" ou leve une erreur VALIDATION sur une commande `partial`.

vi.mock('server-only', () => ({}));
vi.mock('next/server', () => ({ after: vi.fn() }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }));
// Role service : seule la reparation du statut d'une commande historique l'utilise.
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({ rpc: mockAdminRpc })),
}));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/auth/resolve-admin-permission', () => ({ resolveAdminPermission: vi.fn() }));
vi.mock('@/lib/billing/assert-tenant-serving', () => ({
  assertTenantServing: vi.fn(),
  assertTenantServingForKitchen: vi.fn(),
  TenantLockedError: class TenantLockedError extends Error {},
}));
const { orderRow, eqCalls } = vi.hoisted(() => ({
  orderRow: {
    value: { payment_status: 'pending' } as {
      payment_status: string;
      total?: number;
      tip_amount?: number;
    } | null,
  },
  eqCalls: [] as Array<[string, string, unknown]>,
}));
/**
 * Lecture du statut de paiement: `.from('orders').select().eq().eq().maybeSingle()`.
 * Chaque `eq` est enregistre: le filtre `tenant_id` doit etre prouve, pas suppose.
 */
const supabase = {
  from: (table: string) => {
    const chain: Record<string, unknown> = {};
    chain.select = () => chain;
    chain.eq = (col: string, val: unknown) => {
      eqCalls.push([table, col, val]);
      return chain;
    };
    chain.maybeSingle = async () => ({ data: orderRow.value, error: null });
    return chain;
  },
};
vi.mock('@/lib/auth/get-session', () => ({
  getAuthenticatedUserForTenant: vi.fn(async () => ({
    supabase,
    user: { id: 'u-1' },
    adminUserId: 'admin-1',
    // Lot 3 : caissier, "Encaisser" en entier (tout moyen).
    levels: { 'orders.pay': 'full' },
  })),
  AuthError: class AuthError extends Error {},
}));
vi.mock('@/lib/plans/assert-feature', () => ({ isFeatureEntitled: vi.fn(async () => true) }));
vi.mock('@/services/inventory.service', () => ({ createInventoryService: vi.fn() }));
vi.mock('@/services/order-annotation.service', () => ({ createOrderAnnotationService: vi.fn() }));
vi.mock('@/services/order-ready.service', () => ({ createOrderReadyService: vi.fn() }));
vi.mock('@/services/audit.service', () => ({ createAuditService: () => ({ log: vi.fn() }) }));

const { mockMarkPaid, mockGetSummary, mockRecordTender, mockAdminRpc } = vi.hoisted(() => ({
  mockAdminRpc: vi.fn(async () => ({ data: {}, error: null })),
  mockMarkPaid: vi.fn(),
  mockGetSummary: vi.fn(),
  mockRecordTender: vi.fn(),
}));
vi.mock('@/services/order.service', () => ({
  createOrderService: () => ({ markPaid: mockMarkPaid }),
}));
vi.mock('@/services/payment.service', () => ({
  createPaymentService: () => ({
    getSummary: mockGetSummary,
    recordTender: mockRecordTender,
  }),
}));

import { actionMarkOrderPaid } from '@/app/actions/orders';
import { ServiceError } from '@/services/errors';

const TENANT = '22222222-2222-4222-a222-222222222222';
const ORDER = '33333333-3333-4333-a333-333333333333';

describe('actionMarkOrderPaid: commande partiellement payee', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    eqCalls.length = 0;
    orderRow.value = { payment_status: 'pending' };
    // Version #446 de markPaid: elle LEVE sur une commande `partial`. Si
    // l'action l'appelait, ce test le verrait.
    mockMarkPaid.mockRejectedValue(
      new ServiceError('Encaissez le reste depuis le detail de la commande.', 'VALIDATION'),
    );
  });

  it('partial: encaisse le solde restant au registre, sans appeler markPaid', async () => {
    orderRow.value = { payment_status: 'partial' };
    mockGetSummary.mockResolvedValue({ due: 10000, net: 4000, paymentStatus: 'partial' });
    mockRecordTender.mockResolvedValue({ paymentStatus: 'paid', net: 10000 });
    const res = await actionMarkOrderPaid(TENANT, ORDER, 'cash');
    expect(mockRecordTender).toHaveBeenCalledWith(ORDER, TENANT, {
      amount: 6000,
      method: 'cash',
      reference: null,
      cashTendered: null,
      createdBy: 'admin-1',
    });
    expect(res).toEqual({ success: true, paid: true });
    expect(mockMarkPaid).not.toHaveBeenCalled();
    // La lecture prealable est bornee au restaurant de la session.
    expect(eqCalls).toContainEqual(['orders', 'tenant_id', TENANT]);
    expect(eqCalls).toContainEqual(['orders', 'id', ORDER]);
  });

  it('partial en Orange Money: le solde part avec la reference de la transaction', async () => {
    orderRow.value = { payment_status: 'partial' };
    mockGetSummary.mockResolvedValue({ due: 10000, net: 4000, paymentStatus: 'partial' });
    mockRecordTender.mockResolvedValue({ paymentStatus: 'paid', net: 10000 });
    const res = await actionMarkOrderPaid(
      TENANT,
      ORDER,
      'orange_money',
      undefined,
      undefined,
      ' OM-77 ',
    );
    expect(mockRecordTender).toHaveBeenCalledWith(ORDER, TENANT, {
      amount: 6000,
      method: 'orange_money',
      reference: 'OM-77',
      cashTendered: null,
      createdBy: 'admin-1',
    });
    expect(res).toEqual({ success: true, paid: true });
  });

  it('temoin negatif: partial en Orange Money sans reference, rien n est encaisse', async () => {
    orderRow.value = { payment_status: 'partial' };
    const res = await actionMarkOrderPaid(TENANT, ORDER, 'orange_money');
    expect(res.error).toBe('Entrez le numéro de référence reçu sur le téléphone.');
    expect(mockRecordTender).not.toHaveBeenCalled();
  });

  it('course entre deux caisses: l autre a solde, repond deja reglee au lieu d une erreur', async () => {
    orderRow.value = { payment_status: 'partial' };
    mockGetSummary
      .mockResolvedValueOnce({ due: 10000, net: 4000, paymentStatus: 'partial' })
      .mockResolvedValueOnce({ due: 10000, net: 10000, paymentStatus: 'paid' });
    mockRecordTender.mockRejectedValue(
      new ServiceError('Montant superieur au solde du', 'VALIDATION'),
    );
    const res = await actionMarkOrderPaid(TENANT, ORDER, 'cash');
    expect(res).toEqual({ success: true, paid: false });
    // L'autre caisse a solde : si son statut etait reste partial, il est refait.
    expect(mockAdminRpc).toHaveBeenCalledWith('recalculer_reglement_commande', {
      p_order_id: ORDER,
      p_tenant_id: TENANT,
    });
  });

  it('temoin: refus sans course (solde toujours du apres relecture): l erreur reste', async () => {
    orderRow.value = { payment_status: 'partial' };
    mockGetSummary.mockResolvedValue({ due: 10000, net: 4000, paymentStatus: 'partial' });
    mockRecordTender.mockRejectedValue(
      new ServiceError('Montant superieur au solde du', 'VALIDATION'),
    );
    const res = await actionMarkOrderPaid(TENANT, ORDER, 'cash');
    expect(res.error).toBe('Montant superieur au solde du');
  });

  it('B7: une panne interne du registre remonte son code INTERNAL (la file hors ligne rejoue)', async () => {
    orderRow.value = { payment_status: 'partial' };
    mockGetSummary.mockResolvedValue({ due: 10000, net: 4000, paymentStatus: 'partial' });
    mockRecordTender.mockRejectedValue(new ServiceError('Failed to record tender', 'INTERNAL'));
    const res = await actionMarkOrderPaid(TENANT, ORDER, 'cash');
    expect(res).toEqual({ error: 'Failed to record tender', code: 'INTERNAL' });
  });

  it('partial avec pourboire: refuse avec un message, rien n est encaisse', async () => {
    orderRow.value = { payment_status: 'partial' };
    mockGetSummary.mockResolvedValue({ due: 10000, net: 4000, paymentStatus: 'partial' });
    const res = await actionMarkOrderPaid(TENANT, ORDER, 'cash', 500);
    // Message vrai: aucun chemin "depuis sa fiche" pour un pourboire n'existe.
    expect(res.error).toBe(
      'Un pourboire ne peut pas être ajouté à une commande déjà payée en partie. Encaissez le solde sans pourboire.',
    );
    expect(mockRecordTender).not.toHaveBeenCalled();
    expect(mockMarkPaid).not.toHaveBeenCalled();
  });

  // Solde deja nul (encaisse par un autre appareil): "deja reglee", rien n'est
  // encaisse. Depuis record_tender (lot commandes 3.2) le statut suit le
  // registre dans la meme transaction: il n'y a plus de commande coincee.
  it('solde nul: deja reglee, pas de second encaissement', async () => {
    orderRow.value = { payment_status: 'partial' };
    mockGetSummary.mockResolvedValue({ due: 10000, net: 10000, paymentStatus: 'paid' });
    const res = await actionMarkOrderPaid(TENANT, ORDER, 'cash');
    expect(res).toEqual({ success: true, paid: false });
    // Commande historique restee partial : RECALCUL SEUL en base, jamais un
    // "encaisser le solde" fonde sur un solde lu hors verrou.
    expect(mockAdminRpc).toHaveBeenCalledTimes(1);
    expect(mockAdminRpc).toHaveBeenCalledWith('recalculer_reglement_commande', {
      p_order_id: ORDER,
      p_tenant_id: TENANT,
    });
    expect(mockAdminRpc).not.toHaveBeenCalledWith('record_tender', expect.anything());
    expect(mockRecordTender).not.toHaveBeenCalled();
    expect(mockMarkPaid).not.toHaveBeenCalled();
  });

  it('recordTender n a fait entrer aucun argent (net inchange): paid false', async () => {
    orderRow.value = { payment_status: 'partial' };
    mockGetSummary.mockResolvedValue({ due: 10000, net: 4000, paymentStatus: 'partial' });
    // recordTender renvoie 'paid' sans que le net ait bouge (rejeu): CET appel
    // n'a fait entrer aucun argent.
    mockRecordTender.mockResolvedValue({ paymentStatus: 'paid', net: 4000 });
    const res = await actionMarkOrderPaid(TENANT, ORDER, 'cash');
    expect(res).toEqual({ success: true, paid: false });
  });

  it('temoin: deja payee, le chemin rapide repond paid false sans calcul de solde', async () => {
    orderRow.value = { payment_status: 'paid' };
    mockMarkPaid.mockResolvedValue({ paid: false });
    const res = await actionMarkOrderPaid(TENANT, ORDER, 'cash');
    expect(res).toEqual({ success: true, paid: false });
    expect(mockGetSummary).not.toHaveBeenCalled();
    expect(mockRecordTender).not.toHaveBeenCalled();
  });

  it('temoin: pending, le chemin rapide suffit, aucun calcul de solde', async () => {
    orderRow.value = { payment_status: 'pending' };
    mockMarkPaid.mockResolvedValue({ paid: true });
    const res = await actionMarkOrderPaid(TENANT, ORDER, 'cash');
    expect(res).toEqual({ success: true, paid: true });
    expect(mockGetSummary).not.toHaveBeenCalled();
  });

  // Controle du lot C : l'ecran etait reste ouvert sur 5 000 pendant qu'un autre
  // poste prenait 2 000 ; le registre inscrivait 3 000 pour 5 000 recus.
  const pay = (expected: number, tip?: number) =>
    actionMarkOrderPaid(TENANT, ORDER, 'cash', tip, undefined, undefined, undefined, expected);

  it('montant perime sur une commande entamee: refuse, rien au registre', async () => {
    orderRow.value = { payment_status: 'partial', total: 5000, tip_amount: 0 };
    mockGetSummary.mockResolvedValue({ due: 5000, net: 2000, paymentStatus: 'partial' });
    expect(await pay(5000)).toMatchObject({ code: 'VALIDATION' });
    expect(mockRecordTender).not.toHaveBeenCalled();
  });

  it('montant perime sur une commande entiere (article ajoute): refuse', async () => {
    orderRow.value = { payment_status: 'pending', total: 6500, tip_amount: 0 };
    expect(await pay(5000)).toMatchObject({ code: 'VALIDATION' });
    expect(mockMarkPaid).not.toHaveBeenCalled();
  });

  it('montant exact, pourboires compris: encaisse', async () => {
    orderRow.value = { payment_status: 'pending', total: 5000, tip_amount: 500 };
    mockMarkPaid.mockResolvedValue({ paid: true });
    expect(await pay(6500, 1000)).toEqual({ success: true, paid: true });
  });

  it('rejeu apres reglement: deja reglee, jamais un refus', async () => {
    orderRow.value = { payment_status: 'paid', total: 5000, tip_amount: 0 };
    mockMarkPaid.mockResolvedValue({ paid: false });
    expect(await pay(5000)).toEqual({ success: true, paid: false });
  });
});
