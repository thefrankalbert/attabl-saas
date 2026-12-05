// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const toast = vi.fn();
vi.mock('next-intl', () => ({
  useTranslations: (ns: string) => (key: string) => `${ns}.${key}`,
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));

import { useLinkInvitation } from '../useLinkInvitation';

const fetchMock = vi.fn();

function mount() {
  return renderHook(() =>
    useLinkInvitation({ onChanged: vi.fn(), onPlanLimit: vi.fn(), closeInviteModal: vi.fn() }),
  );
}

beforeEach(() => {
  toast.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

/**
 * Audit PR #550 M2 : le 429 du "Nouveau lien" doit dire "plafond quotidien"
 * quand c'est le plafond quotidien, et "trop d'essais" sinon.
 */
describe('"Nouveau lien" : message du 429', () => {
  it('429 avec code DAILY_LIMIT : message du plafond quotidien', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: 'x', code: 'DAILY_LIMIT' }), { status: 429 }),
    );
    const { result } = mount();
    await act(async () => result.current.handleRegenerate('inv-1', 'Awa'));
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'users.linkDailyLimit' }),
    );
  });

  it('temoin negatif : 429 sans code (limiteur de debit) : message "trop d essais"', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: 'x' }), { status: 429 }));
    const { result } = mount();
    await act(async () => result.current.handleRegenerate('inv-1', 'Awa'));
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'users.linkRateLimited' }),
    );
  });
});
