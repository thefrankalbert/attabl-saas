import { describe, it, expect, vi, beforeEach } from 'vitest';

// Fin d'essai: le proprietaire exporte ses commandes et sa carte pendant les
// 3 jours qui suivent le gel. La route passe par le VRAI resolveLiveMember et
// la VRAIE regle de fenetre (trial-end-window), sur un client simule.

vi.mock('@/lib/rate-limit', () => ({
  checkoutLimiter: { check: vi.fn() },
  getClientIp: vi.fn().mockReturnValue('127.0.0.1'),
}));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('next/headers', () => ({ headers: vi.fn() }));
vi.mock('@/lib/cache', () => ({ getTenant: vi.fn() }));
const { exportCsv } = vi.hoisted(() => ({ exportCsv: vi.fn() }));
vi.mock('@/services/data-export.service', () => ({
  createDataExportService: () => ({ exportCsv }),
}));

import { GET } from '../billing/export/route';
import { checkoutLimiter } from '@/lib/rate-limit';
import { createClient } from '@/lib/supabase/server';
import { headers } from 'next/headers';
import { getTenant } from '@/lib/cache';

function as(postes: string[]) {
  const admin = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({
      data: { id: 'admin-1', postes, permission_overrides: null, is_super_admin: false },
      error: null,
    }),
  };
  const poste = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockResolvedValue({ data: [], error: null }),
  };
  vi.mocked(createClient).mockResolvedValue({
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null }),
    },
    from: vi.fn((table: string) => (table === 'poste_permissions' ? poste : admin)),
  } as unknown as Awaited<ReturnType<typeof createClient>>);
}

function tenant(trialEndedHoursAgo: number, freeze_reason = 'trial_expired') {
  vi.mocked(getTenant).mockResolvedValue({
    id: 'tenant-1',
    slug: 'resto',
    currency: 'XOF',
    subscription_status: 'frozen',
    freeze_reason,
    trial_ends_at: new Date(Date.now() - trialEndedHoursAgo * 3_600_000).toISOString(),
  } as unknown as Awaited<ReturnType<typeof getTenant>>);
}

const req = (type: string) => new Request(`http://localhost/api/billing/export?type=${type}`);

describe('GET /api/billing/export', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(checkoutLimiter.check).mockResolvedValue({
      success: true,
      limit: 10,
      remaining: 9,
      reset: Date.now() + 60_000,
    });
    vi.mocked(headers).mockResolvedValue(
      new Headers({ 'x-tenant-slug': 'resto' }) as unknown as Awaited<ReturnType<typeof headers>>,
    );
    exportCsv.mockResolvedValue('csv');
  });

  it('proprietaire, essai gele depuis 2 jours: CSV telecharge, pour SON restaurant', async () => {
    as(['owner']);
    tenant(48);
    const res = await GET(req('orders'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="resto-commandes.csv"',
    );
    expect(await res.text()).toBe('csv');
    expect(exportCsv).toHaveBeenCalledWith('tenant-1', 'orders', 'XOF');
  });

  it('fenetre passee: 403, rien lu (temoin negatif)', async () => {
    as(['owner']);
    tenant(36 + 72 + 1);
    expect((await GET(req('menu'))).status).toBe(403);
    expect(exportCsv).not.toHaveBeenCalled();
  });

  it('gel pour impaye: 403 (pas une fin d essai)', async () => {
    as(['owner']);
    tenant(10, 'past_due_overdue');
    expect((await GET(req('menu'))).status).toBe(403);
  });

  it('un cuisinier ne telecharge rien (403)', async () => {
    as(['cook']);
    tenant(10);
    expect((await GET(req('orders'))).status).toBe(403);
    expect(exportCsv).not.toHaveBeenCalled();
  });

  it('type inconnu: 400', async () => {
    as(['owner']);
    tenant(10);
    expect((await GET(req('users'))).status).toBe(400);
  });
});
