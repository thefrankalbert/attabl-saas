import { beforeEach, describe, expect, it, vi } from 'vitest';

const digest = vi.hoisted(() => vi.fn());
vi.mock('@/services/notification.service', () => ({ sendDailyStockDigests: digest }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn(() => ({})) }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { GET } from '@/app/api/cron/stock-digest/route';

const call = (auth?: string) =>
  GET(
    new Request('http://localhost/api/cron/stock-digest', {
      headers: auth ? { authorization: auth } : {},
    }),
  );

describe('GET /api/cron/stock-digest', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('CRON_SECRET', 'test-cron-secret');
    digest.mockResolvedValue({ sent: 2, failed: 0 });
  });

  it('refuse sans le secret de la tache', async () => {
    expect((await call()).status).toBe(401);
    expect((await call('Bearer faux')).status).toBe(401);
    expect(digest).not.toHaveBeenCalled();
  });

  it('avec le secret : envoie et compte', async () => {
    const response = await call('Bearer test-cron-secret');
    expect(await response.json()).toEqual({ success: true, sent: 2, failed: 0 });
  });

  it('un envoi rate : 500, avec le compte', async () => {
    digest.mockResolvedValue({ sent: 2, failed: 1 });
    const response = await call('Bearer test-cron-secret');
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ success: false, sent: 2, failed: 1 });
  });

  it('erreur de la base : 500, donc passage en erreur dans le moniteur', async () => {
    digest.mockRejectedValue(new Error('boom'));
    expect((await call('Bearer test-cron-secret')).status).toBe(500);
  });
});
