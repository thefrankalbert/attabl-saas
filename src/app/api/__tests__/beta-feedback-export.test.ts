import { beforeEach, describe, expect, it, vi } from 'vitest';

// Route d'export des retours beta vers l'atelier local : jeton dedie, limite de
// debit, jamais le numero WhatsApp, accuse de reception qui ne touche que "nouveau".
const { listForExport, markExported, limiterCheck, admin } = vi.hoisted(() => ({
  listForExport: vi.fn(),
  markExported: vi.fn(),
  limiterCheck: vi.fn(),
  admin: { marker: 'service_role' },
}));

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn(() => admin) }));
vi.mock('@/services/beta-feedback.service', () => ({
  createBetaFeedbackService: vi.fn(() => ({ listForExport, markExported })),
}));
vi.mock('@/lib/rate-limit', () => ({
  betaFeedbackExportLimiter: { check: limiterCheck },
  getClientIp: () => '127.0.0.1',
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const ID = '3f1c2b4a-1111-4222-8333-444455556666';
const URL = 'http://localhost/api/beta-feedback/export';

function get(auth?: string): Request {
  return new Request(URL, { method: 'GET', headers: auth ? { authorization: auth } : {} });
}
function post(body: unknown, auth = 'Bearer jeton-de-test-assez-long-0123456789'): Request {
  return new Request(URL, {
    method: 'POST',
    headers: { authorization: auth, 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('/api/beta-feedback/export', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.stubEnv('BETA_FEEDBACK_EXPORT_TOKEN', 'jeton-de-test-assez-long-0123456789');
    limiterCheck.mockResolvedValue({ success: true });
    listForExport.mockResolvedValue([{ id: ID, prenom: 'Awa' }]);
    markExported.mockResolvedValue(1);
  });

  it('sans le bon jeton : 401, rien n est lu ni marque', async () => {
    const { GET, POST } = await import('@/app/api/beta-feedback/export/route');
    expect((await GET(get())).status).toBe(401);
    expect((await GET(get('Bearer faux'))).status).toBe(401);
    expect((await POST(post({ ids: [ID] }, 'Bearer faux'))).status).toBe(401);
    expect(listForExport).not.toHaveBeenCalled();
    expect(markExported).not.toHaveBeenCalled();
  });

  it('jeton non configure : 503, route fermee', async () => {
    vi.stubEnv('BETA_FEEDBACK_EXPORT_TOKEN', '');
    const { GET } = await import('@/app/api/beta-feedback/export/route');
    expect((await GET(get('Bearer '))).status).toBe(503);
    expect(listForExport).not.toHaveBeenCalled();
  });

  it('jeton configure trop court : 503, meme presente a l identique', async () => {
    vi.stubEnv('BETA_FEEDBACK_EXPORT_TOKEN', 'court');
    const { GET } = await import('@/app/api/beta-feedback/export/route');
    expect((await GET(get('Bearer court'))).status).toBe(503);
    expect(listForExport).not.toHaveBeenCalled();
  });

  it('limite de debit atteinte : 429, avant meme de regarder le jeton', async () => {
    limiterCheck.mockResolvedValue({ success: false });
    const { GET } = await import('@/app/api/beta-feedback/export/route');
    expect((await GET(get('Bearer jeton-de-test-assez-long-0123456789'))).status).toBe(429);
    expect(listForExport).not.toHaveBeenCalled();
  });

  it('GET avec le jeton : liste les retours (client service_role), sans cache', async () => {
    const { GET } = await import('@/app/api/beta-feedback/export/route');
    const res = await GET(get('Bearer jeton-de-test-assez-long-0123456789'));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ retours: [{ id: ID, prenom: 'Awa' }] });
    expect(listForExport).toHaveBeenCalledWith(100);
  });

  it('POST avec le jeton : marque les ids recus et rend le compte', async () => {
    const { POST } = await import('@/app/api/beta-feedback/export/route');
    const res = await POST(post({ ids: [ID] }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ marques: 1 });
    expect(markExported).toHaveBeenCalledWith([ID]);
  });

  it('POST invalide (pas un uuid, liste vide, JSON casse) : 400, rien marque', async () => {
    const { POST } = await import('@/app/api/beta-feedback/export/route');
    expect((await POST(post({ ids: ['pas-un-uuid'] }))).status).toBe(400);
    expect((await POST(post({ ids: [] }))).status).toBe(400);
    expect((await POST(post('{casse'))).status).toBe(400);
    expect(markExported).not.toHaveBeenCalled();
  });

  it('POST limite atteinte : 429, rien marque', async () => {
    limiterCheck.mockResolvedValue({ success: false });
    const { POST } = await import('@/app/api/beta-feedback/export/route');
    expect((await POST(post({ ids: [ID] }))).status).toBe(429);
    expect(markExported).not.toHaveBeenCalled();
  });

  it('POST de plus de 100 ids : 400 (un passage ne depasse jamais 100)', async () => {
    const { POST } = await import('@/app/api/beta-feedback/export/route');
    const ids = Array.from({ length: 101 }, () => ID);
    expect((await POST(post({ ids }))).status).toBe(400);
    expect(markExported).not.toHaveBeenCalled();
  });

  it('erreur du service : 500 sans detail, ni en lecture ni en accuse', async () => {
    listForExport.mockRejectedValue(new Error('boom'));
    markExported.mockRejectedValue(new Error('boom'));
    const { GET, POST } = await import('@/app/api/beta-feedback/export/route');
    const g = await GET(get('Bearer jeton-de-test-assez-long-0123456789'));
    expect(g.status).toBe(500);
    expect(JSON.stringify(await g.json())).not.toContain('boom');
    expect((await POST(post({ ids: [ID] }))).status).toBe(500);
  });
});
