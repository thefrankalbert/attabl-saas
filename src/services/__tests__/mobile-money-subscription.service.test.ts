import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createMobileMoneySubscriptionService } from '@/services/mobile-money-subscription.service';
import {
  balanceFingerprint,
  decryptBalance,
  encryptBalance,
} from '@/lib/billing/orange-money/balance-cipher';
import { parseOrangeMoneyReceipt } from '@/lib/billing/orange-money/parse-sms';

// Valeurs INVENTEES : jamais de vrai SMS, numero ou solde dans le depot public.
const NOW = new Date('2026-12-12T10:00:00Z');
const TENANT = '11111111-1111-1111-1111-111111111111';
const REF = 'CI261201.0930.11223344';
const smsText = (amount: string, balance: string) =>
  `Cher client, vous avez recu ${amount} FCFA, Frais:  FCFA, Taxe: FCFA de 70112233 NOM. Votre solde est de ${balance} FCFA. ID Trans: ${REF}. Merci d'utiliser Orange Money.`;

interface Mock {
  tenant?: Record<string, unknown> | null;
  device?: { balance_enc: string | null } | null;
  existingSms?:
    | boolean
    | {
        amount?: number;
        payer_msisdn?: string | null;
        body_redacted?: string;
        balance_fp?: string | null;
      };
  rpcResult?: Record<string, unknown> | boolean;
  swapRows?: number;
  anchorWriteFails?: boolean;
}

function mockAdmin(opts: Mock) {
  const inserted: Record<string, unknown>[] = [];
  const updates: Record<string, unknown>[] = [];
  const rpc = vi
    .fn()
    .mockResolvedValue({ data: opts.rpcResult ?? { outcome: 'no_sms' }, error: null });
  const from = vi.fn((table: string) => {
    let isUpdate = false;
    const q = {
      select: () => q,
      eq: () => q,
      gt: () => q,
      is: () => q,
      maybeSingle: async () => {
        if (table === 'tenants') return { data: opts.tenant ?? null, error: null };
        if (table === 'subscription_mm_devices') return { data: opts.device ?? null, error: null };
        if (table === 'subscription_mm_sms')
          return {
            data: opts.existingSms
              ? {
                  id: 's',
                  amount: 39000,
                  payer_msisdn: '70112233',
                  body_redacted: parseOrangeMoneyReceipt(smsText('39000.0', '0'))?.bodyRedacted,
                  // Le meme solde que le SMS rejoue des tests (49000.50 FCFA).
                  balance_fp: balanceFingerprint(4900050),
                  ...(typeof opts.existingSms === 'object' ? opts.existingSms : {}),
                }
              : null,
            error: null,
          };
        return { data: null, error: null };
      },
      upsert: async () => ({ error: null }),
      insert: async (row: Record<string, unknown>) => {
        inserted.push({ table, ...row });
        return { error: null };
      },
      update: (row: Record<string, unknown>) => {
        isUpdate = true;
        updates.push({ table, ...row });
        return q;
      },
      then: (resolve: (v: unknown) => void) =>
        resolve(
          isUpdate && opts.anchorWriteFails && table === 'subscription_mm_devices'
            ? { data: null, error: { message: 'panne' } }
            : isUpdate
              ? { data: Array.from({ length: opts.swapRows ?? 1 }, () => ({})), error: null }
              : { data: null, error: null },
        ),
    };
    return q;
  });
  return { client: { from, rpc } as unknown as SupabaseClient, inserted, updates, rpc };
}

const liveTenant = { id: TENANT, currency: 'XOF', deleted_at: null, suspended_at: null };
const declare = (over: Record<string, unknown> = {}) => ({
  plan: 'starter' as const,
  billingInterval: 'monthly' as const,
  transactionRef: REF,
  payerPhone: '70 11 22 33',
  ...over,
});

beforeEach(() => {
  vi.stubEnv('MOBILE_MONEY_BALANCE_KEY', randomBytes(32).toString('base64'));
});
afterEach(() => vi.unstubAllEnvs());

describe('declare', () => {
  it('fixe le montant cote serveur, normalise numero et payeur, en un seul appel atomique', async () => {
    const { client, rpc } = mockAdmin({
      tenant: liveTenant,
      rpcResult: { outcome: 'no_sms', payment_id: 'p1' },
    });
    const res = await createMobileMoneySubscriptionService(client).declare(
      TENANT,
      'user-1',
      declare({ plan: 'pro', billingInterval: 'yearly', transactionRef: ` ${REF.toLowerCase()} ` }),
      NOW,
    );
    expect(rpc).toHaveBeenCalledWith(
      'mm_declare',
      expect.objectContaining({
        p_tenant_id: TENANT,
        p_amount: 804000,
        p_ref: REF,
        p_payer: '70112233',
        p_currency: 'XOF',
      }),
    );
    expect(res).toMatchObject({ status: 'pending', paymentId: 'p1' });
  });

  it('rend applique quand le SMS est deja la', async () => {
    const { client } = mockAdmin({
      tenant: liveTenant,
      rpcResult: { outcome: 'applied', payment_id: 'p1', period_end: '2027-01-12T10:00:00Z' },
    });
    const res = await createMobileMoneySubscriptionService(client).declare(
      TENANT,
      'u',
      declare(),
      NOW,
    );
    expect(res).toMatchObject({ status: 'applied', periodEnd: '2027-01-12T10:00:00Z' });
  });

  it.each(['ref_used', 'already_open'])('refuse %s (CONFLICT)', async (outcome) => {
    const { client } = mockAdmin({ tenant: liveTenant, rpcResult: { outcome } });
    await expect(
      createMobileMoneySubscriptionService(client).declare(TENANT, 'u', declare(), NOW),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('refuse un restaurant suspendu ou hors zone XOF', async () => {
    for (const tenant of [
      { ...liveTenant, suspended_at: '2026-01-01' },
      { ...liveTenant, currency: 'XAF' },
    ]) {
      const { client, rpc } = mockAdmin({ tenant });
      await expect(
        createMobileMoneySubscriptionService(client).declare(TENANT, 'u', declare(), NOW),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
      expect(rpc).not.toHaveBeenCalled();
    }
  });

  it('refuse un numero de transaction ou de payeur illisible', async () => {
    const { client } = mockAdmin({ tenant: liveTenant });
    const svc = createMobileMoneySubscriptionService(client);
    await expect(
      svc.declare(TENANT, 'u', declare({ transactionRef: 'abc' }), NOW),
    ).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(
      svc.declare(TENANT, 'u', declare({ payerPhone: '123' }), NOW),
    ).rejects.toMatchObject({
      code: 'VALIDATION',
    });
  });
});

describe('recordSms : continuite du solde', () => {
  const sms = (amount: string, balance: string) => ({
    deviceId: 'tel-1',
    sender: 'OrangeMoney',
    text: smsText(amount, balance),
    receivedAt: NOW,
  });

  it('ignore un SMS qui n est pas une reception, sans rien stocker', async () => {
    const { client, inserted, rpc } = mockAdmin({});
    const res = await createMobileMoneySubscriptionService(client).recordSms(
      { deviceId: 'tel-1', sender: 'OrangeMoney', text: 'Bonus offert !', receivedAt: NOW },
      NOW,
    );
    expect(res.outcome).toBe('ignored');
    expect(inserted).toHaveLength(0);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('solde precedent + montant = solde annonce : ok, et la reference avance', async () => {
    const { client, inserted, updates } = mockAdmin({
      device: { balance_enc: encryptBalance(1_000_050) },
    });
    await createMobileMoneySubscriptionService(client).recordSms(sms('39000.0', '49000.50'), NOW);
    const row = inserted.find((r) => r.table === 'subscription_mm_sms');
    expect(row).toMatchObject({ balance_check: 'ok', payer_msisdn: '70112233', amount: 39000 });
    const anchor = updates.find((u) => u.table === 'subscription_mm_devices');
    expect(decryptBalance(anchor?.balance_enc as string)).toBe(4_900_050);
    // Le texte stocke ne contient jamais le solde en clair.
    expect(String(row?.body_redacted)).not.toContain('49000');
    // Le SMS ne garde aucun solde (ni clair, ni chiffre) : seule la reference le porte.
    expect(row).not.toHaveProperty('balance_enc');
  });

  it('faux SMS (solde invente) : mismatch, la reference ne bouge pas', async () => {
    const { client, inserted, updates } = mockAdmin({
      device: { balance_enc: encryptBalance(1_000_050) },
    });
    await createMobileMoneySubscriptionService(client).recordSms(sms('39000.0', '99999.00'), NOW);
    expect(inserted.find((r) => r.table === 'subscription_mm_sms')).toMatchObject({
      balance_check: 'mismatch',
    });
    expect(updates.filter((u) => u.table === 'subscription_mm_devices')).toHaveLength(0);
  });

  it('pas de reference connue, ou un autre SMS a avance la reference : unknown', async () => {
    const none = mockAdmin({ device: { balance_enc: null } });
    await createMobileMoneySubscriptionService(none.client).recordSms(
      sms('39000.0', '49000.50'),
      NOW,
    );
    expect(none.inserted[0]).toMatchObject({ balance_check: 'unknown' });

    const raced = mockAdmin({ device: { balance_enc: encryptBalance(1_000_050) }, swapRows: 0 });
    await createMobileMoneySubscriptionService(raced.client).recordSms(
      sms('39000.0', '49000.50'),
      NOW,
    );
    // Insere 'ok', puis remis a 'unknown' quand l'echange de reference echoue (N12).
    expect(raced.inserted[0]).toMatchObject({ balance_check: 'ok' });
    expect(raced.updates).toContainEqual(
      expect.objectContaining({ table: 'subscription_mm_sms', balance_check: 'unknown' }),
    );
  });

  it('ecriture de la reference en panne : SMS remis a unknown, rien d applique seul', async () => {
    const { client, updates } = mockAdmin({
      device: { balance_enc: encryptBalance(1_000_050) },
      anchorWriteFails: true,
    });
    await createMobileMoneySubscriptionService(client).recordSms(sms('39000.0', '49000.50'), NOW);
    expect(updates).toContainEqual(
      expect.objectContaining({ table: 'subscription_mm_sms', balance_check: 'unknown' }),
    );
  });

  it('sans cle de chiffrement : unknown (jamais applique seul)', async () => {
    vi.stubEnv('MOBILE_MONEY_BALANCE_KEY', '');
    const { client, inserted } = mockAdmin({ device: { balance_enc: 'v1.a.b.c' } });
    await createMobileMoneySubscriptionService(client).recordSms(sms('39000.0', '49000.50'), NOW);
    expect(inserted[0]).toMatchObject({ balance_check: 'unknown' });
  });

  it('meme numero, autre contenu : conflit signale, le solde de la ligne n est pas declasse', async () => {
    const { client, inserted, updates } = mockAdmin({
      existingSms: { amount: 1000, payer_msisdn: '70112233' },
    });
    await createMobileMoneySubscriptionService(client).recordSms(sms('39000.0', '49000.50'), NOW);
    expect(inserted.filter((r) => r.table === 'subscription_mm_sms')).toHaveLength(0);
    expect(updates).toContainEqual(
      expect.objectContaining({ table: 'subscription_mm_sms', conflict_at: NOW.toISOString() }),
    );
    expect(
      updates.filter((u) => 'balance_check' in u && u.balance_check === 'mismatch'),
    ).toHaveLength(0);
  });

  it('meme numero, meme texte, autre solde : conflit signale (B10)', async () => {
    const { client, updates } = mockAdmin({
      existingSms: { balance_fp: balanceFingerprint(100) },
    });
    await createMobileMoneySubscriptionService(client).recordSms(sms('39000.0', '49000.50'), NOW);
    expect(updates).toContainEqual(expect.objectContaining({ conflict_at: NOW.toISOString() }));
  });

  it('meme numero, meme montant et payeur, autre texte : conflit signale aussi', async () => {
    const { client, updates } = mockAdmin({
      existingSms: { body_redacted: 'texte fabrique' },
    });
    await createMobileMoneySubscriptionService(client).recordSms(sms('39000.0', '49000.50'), NOW);
    expect(updates).toContainEqual(expect.objectContaining({ conflict_at: NOW.toISOString() }));
  });

  it('SMS rejoue : rien de reinsere, verdict duplicate', async () => {
    const { client, inserted, updates } = mockAdmin({
      existingSms: true,
      rpcResult: { outcome: 'applied' },
    });
    const res = await createMobileMoneySubscriptionService(client).recordSms(
      sms('39000.0', '49000.50'),
      NOW,
    );
    expect(res.outcome).toBe('duplicate');
    expect(inserted).toHaveLength(0);
    // Meme contenu : simple rejeu, rien n'est marque (temoin negatif).
    expect(updates.filter((u) => 'conflict_at' in u)).toHaveLength(0);
  });
});

describe('solde de reference (contre-audit N1)', () => {
  it('confirmer un SMS au solde non verifie ne touche JAMAIS la reference (temoin negatif)', async () => {
    const { client, updates } = mockAdmin({ rpcResult: { outcome: 'applied', tenant_id: 't1' } });
    const res = await createMobileMoneySubscriptionService(client).decide(
      { paymentId: 'p1', decision: 'confirm', receivedAmount: 39000, reason: 'verifie' },
      { userId: 'admin-1' },
      NOW,
    );
    expect(res.outcome).toBe('applied');
    expect(updates.filter((u) => u.table === 'subscription_mm_devices')).toHaveLength(0);
  });

  it('le solde reel saisi devient la reference, chiffree, journal dans la meme transaction', async () => {
    const { client, rpc } = mockAdmin({ rpcResult: true });
    await createMobileMoneySubscriptionService(client).setBalanceAnchor('tel-1', 4_821_050, {
      userId: 'admin-1',
      email: 'admin@example.test',
    });
    const args = rpc.mock.calls[0];
    expect(args[0]).toBe('mm_set_balance');
    expect(args[1]).toMatchObject({ p_device_id: 'tel-1', p_actor: 'admin-1' });
    expect(decryptBalance(args[1].p_balance_enc as string)).toBe(4_821_050);
  });

  it('telephone inconnu : erreur (temoin negatif)', async () => {
    const { client } = mockAdmin({ rpcResult: false });
    await expect(
      createMobileMoneySubscriptionService(client).setBalanceAnchor('inconnu', 100, {
        userId: 'admin-1',
      }),
    ).rejects.toThrow('Téléphone inconnu');
  });

  it('sans cle de chiffrement : refus, rien ecrit', async () => {
    vi.stubEnv('MOBILE_MONEY_BALANCE_KEY', '');
    const { client, rpc } = mockAdmin({});
    await expect(
      createMobileMoneySubscriptionService(client).setBalanceAnchor('tel-1', 100, {
        userId: 'admin-1',
      }),
    ).rejects.toThrow('MOBILE_MONEY_BALANCE_KEY');
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('decide', () => {
  it('transmet acteur et envois supplementaires a la fonction SQL (journal dans la meme transaction)', async () => {
    const { client, rpc } = mockAdmin({ rpcResult: { outcome: 'refused' } });
    await createMobileMoneySubscriptionService(client).decide(
      {
        paymentId: 'p1',
        decision: 'confirm',
        receivedAmount: 39000,
        reason: 'deux envois',
        extraTransactionRefs: [' ci261201.0931.55667788 '],
      },
      { userId: 'admin-1', email: 'admin@example.test' },
      NOW,
    );
    expect(rpc).toHaveBeenCalledWith(
      'mm_admin_decide',
      expect.objectContaining({
        p_actor: 'admin-1',
        p_actor_email: 'admin@example.test',
        p_extra_refs: ['CI261201.0931.55667788'],
      }),
    );
  });

  it('un envoi supplementaire illisible est refuse sans appeler la base', async () => {
    const { client, rpc } = mockAdmin({});
    const res = await createMobileMoneySubscriptionService(client).decide(
      {
        paymentId: 'p1',
        decision: 'confirm',
        receivedAmount: 1,
        reason: 'x',
        extraTransactionRefs: ['?'],
      },
      { userId: 'a' },
      NOW,
    );
    expect(res.outcome).toBe('extra_sms_unavailable');
    expect(rpc).not.toHaveBeenCalled();
  });
});
