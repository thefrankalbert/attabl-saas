import { describe, it, expect, vi, beforeEach } from 'vitest';

// Fin d'essai: le proprietaire exporte ses commandes et sa carte pendant les
// 3 jours qui suivent le gel. La route passe par le VRAI resolveLiveMember et
// la VRAIE regle de fenetre (trial-end-window), sur un client simule.

vi.mock('@/lib/rate-limit', () => ({
  dataExportLimiter: { check: vi.fn() },
  getClientIp: vi.fn().mockReturnValue('127.0.0.1'),
}));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('next/headers', () => ({ headers: vi.fn() }));
vi.mock('@/lib/cache', () => ({ getTenant: vi.fn() }));
const { exportCsv, exportTable } = vi.hoisted(() => ({ exportCsv: vi.fn(), exportTable: vi.fn() }));
vi.mock('@/services/data-export.service', () => ({
  createDataExportService: () => ({ exportCsv, exportTable }),
}));

import { GET } from '../billing/export/route';
import { dataExportLimiter } from '@/lib/rate-limit';
import { createClient } from '@/lib/supabase/server';
import { headers } from 'next/headers';
import { getTenant } from '@/lib/cache';

function as(
  postes: string[],
  opts: {
    overrides?: Record<string, boolean>;
    member?: boolean;
    user?: { id: string; factors?: { status: string }[] } | null;
    aal?: string;
  } = {},
) {
  const admin = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({
      data:
        opts.member === false
          ? null
          : {
              id: 'admin-1',
              postes,
              permission_overrides: opts.overrides ?? null,
              is_super_admin: false,
            },
      error: null,
    }),
  };
  const poste = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockResolvedValue({ data: [], error: null }),
  };
  const user = opts.user === undefined ? { id: 'user-1' } : opts.user;
  vi.mocked(createClient).mockResolvedValue({
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user }, error: null }),
      getClaims: vi.fn().mockResolvedValue({ data: { claims: { aal: opts.aal ?? 'aal1' } } }),
    },
    from: vi.fn((table: string) => (table === 'poste_permissions' ? poste : admin)),
  } as unknown as Awaited<ReturnType<typeof createClient>>);
}

function tenant(trialEndedHoursAgo: number, freeze_reason = 'trial_expired') {
  vi.mocked(getTenant).mockResolvedValue({
    id: 'tenant-1',
    slug: 'resto',
    currency: 'XOF',
    country: 'BJ',
    subscription_status: 'frozen',
    freeze_reason,
    trial_ends_at: new Date(Date.now() - trialEndedHoursAgo * 3_600_000).toISOString(),
  } as unknown as Awaited<ReturnType<typeof getTenant>>);
}

function activeTenant(over: Record<string, unknown> = {}) {
  vi.mocked(getTenant).mockResolvedValue({
    id: 'tenant-1',
    slug: 'resto',
    currency: 'XOF',
    country: 'BJ',
    is_active: true,
    subscription_status: 'active',
    freeze_reason: null,
    trial_ends_at: null,
    ...over,
  } as unknown as Awaited<ReturnType<typeof getTenant>>);
}

const req = (type: string, format?: string) =>
  new Request(
    `http://localhost/api/billing/export?type=${type}${format ? `&format=${format}` : ''}`,
  );

describe('GET /api/billing/export', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(dataExportLimiter.check).mockResolvedValue({
      success: true,
      limit: 10,
      remaining: 9,
      reset: Date.now() + 60_000,
    });
    vi.mocked(headers).mockResolvedValue(
      new Headers({ 'x-tenant-slug': 'resto' }) as unknown as Awaited<ReturnType<typeof headers>>,
    );
    exportCsv.mockResolvedValue('csv');
    exportTable.mockResolvedValue({ header: ['A'], rows: [['1']], truncated: false });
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
    expect(exportCsv).toHaveBeenCalledWith('tenant-1', 'orders', 'XOF', 'Africa/Porto-Novo');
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

  it('non connecte: 401, rien lu', async () => {
    as(['owner'], { user: null });
    tenant(10);
    expect((await GET(req('orders'))).status).toBe(401);
    expect(exportCsv).not.toHaveBeenCalled();
  });

  it('double authentification non satisfaite (aal1 avec facteur verifie): 403 MFA_REQUIRED', async () => {
    as(['owner'], { user: { id: 'user-1', factors: [{ status: 'verified' }] }, aal: 'aal1' });
    tenant(10);
    const res = await GET(req('orders'));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'MFA_REQUIRED' });
    expect(exportCsv).not.toHaveBeenCalled();
  });

  it('temoin: avec le facteur ET aal2, l export passe', async () => {
    as(['owner'], { user: { id: 'user-1', factors: [{ status: 'verified' }] }, aal: 'aal2' });
    tenant(10);
    expect((await GET(req('orders'))).status).toBe(200);
  });

  it('membre d un autre restaurant: 404, rien lu', async () => {
    as(['owner'], { member: false });
    tenant(10);
    expect((await GET(req('orders'))).status).toBe(404);
    expect(exportCsv).not.toHaveBeenCalled();
  });

  it('trop de demandes: 429, rien lu', async () => {
    vi.mocked(dataExportLimiter.check).mockResolvedValue({
      success: false,
      limit: 10,
      remaining: 0,
      reset: Date.now() + 60_000,
    });
    as(['owner']);
    tenant(10);
    const res = await GET(req('orders'));
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('60');
    expect(exportCsv).not.toHaveBeenCalled();
  });

  it('billing.manage sans reports.money (la RLS L2-B ferme les commandes): 403 (temoin: proprietaire 200)', async () => {
    as(['cook'], { overrides: { 'billing.manage': true } });
    tenant(10);
    expect((await GET(req('orders'))).status).toBe(403);
    expect(exportCsv).not.toHaveBeenCalled();

    as(['cook'], { overrides: { 'billing.manage': true, 'reports.money': true } });
    expect((await GET(req('orders'))).status).toBe(200);
  });

  it('abonnement actif: le proprietaire exporte depuis les Reglages (200)', async () => {
    as(['owner']);
    activeTenant();
    const res = await GET(req('menu'));
    expect(res.status).toBe(200);
    expect(exportCsv).toHaveBeenCalledWith('tenant-1', 'menu', 'XOF', 'Africa/Porto-Novo');
  });

  it('abonnement actif sans droits: 403 INSUFFICIENT_RIGHTS, rien lu (temoin negatif)', async () => {
    as(['cook']);
    activeTenant();
    const res = await GET(req('orders'));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'INSUFFICIENT_RIGHTS' });
    expect(exportCsv).not.toHaveBeenCalled();
  });

  it('restaurant suspendu, hors fenetre de gel: 403 EXPORT_CLOSED', async () => {
    as(['owner']);
    activeTenant({ suspended_at: new Date().toISOString() });
    const res = await GET(req('orders'));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'EXPORT_CLOSED' });
    expect(exportCsv).not.toHaveBeenCalled();
  });

  it('format=table: les memes lignes en JSON pour le PDF, du restaurant de la session', async () => {
    as(['owner']);
    activeTenant({ name: 'Chez Mariam' });
    const res = await GET(req('orders', 'table'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      header: ['A'],
      rows: [['1']],
      truncated: false,
      currency: 'XOF',
      restaurantName: 'Chez Mariam',
      basename: 'resto-commandes',
    });
    expect(exportTable).toHaveBeenCalledWith('tenant-1', 'orders', 'XOF');
    expect(exportCsv).not.toHaveBeenCalled();
  });

  it('format=table sans droits ou format inconnu: 403 / 400, rien lu (temoin negatif)', async () => {
    as(['cook']);
    activeTenant();
    expect((await GET(req('orders', 'table'))).status).toBe(403);
    as(['owner']);
    expect((await GET(req('orders', 'xml'))).status).toBe(400);
    expect(exportTable).not.toHaveBeenCalled();
    expect(exportCsv).not.toHaveBeenCalled();
  });
});
