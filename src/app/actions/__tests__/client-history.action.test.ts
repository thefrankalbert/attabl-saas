import { beforeEach, expect, it, vi } from 'vitest';
import { AuthError } from '@/lib/auth/get-session';

const { requireSuperAdmin, loadClientHistory } = vi.hoisted(() => ({
  requireSuperAdmin: vi.fn(),
  loadClientHistory: vi.fn(),
}));
vi.mock('@/lib/auth/require-super-admin', () => ({ requireSuperAdmin }));
vi.mock('@/services/client-history.service', () => ({ loadClientHistory }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn() } }));

import { actionGetClientHistory } from '../mobile-money-admin';

const ID = '3f2b8c1e-5d4a-4b6e-9c7d-1a2b3c4d5e6f';

beforeEach(() => {
  vi.resetAllMocks();
});

it('sans super administrateur, rien n est lu', async () => {
  requireSuperAdmin.mockRejectedValue(new AuthError('Interdit', 403));
  expect(await actionGetClientHistory(ID)).toMatchObject({ error: 'Interdit' });
  expect(loadClientHistory).not.toHaveBeenCalled();
});

it('un identifiant invalide est refuse avant la base', async () => {
  expect(await actionGetClientHistory('1 or 1=1')).toEqual({ error: 'Restaurant invalide.' });
  expect(loadClientHistory).not.toHaveBeenCalled();
});

it('une lecture ratee se dit, sans detail technique', async () => {
  loadClientHistory.mockRejectedValue(new Error('relation inconnue'));
  expect(await actionGetClientHistory(ID)).toEqual({ error: 'Historique illisible.' });
});

it('rend l historique du restaurant demande', async () => {
  const history = { payments: [], audit: [], keptOpen: [] };
  loadClientHistory.mockResolvedValue(history);
  expect(await actionGetClientHistory(ID)).toEqual({ history });
  expect(loadClientHistory).toHaveBeenCalledWith({}, ID);
});
