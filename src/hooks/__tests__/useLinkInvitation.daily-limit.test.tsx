// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const toast = vi.fn();
vi.mock('next-intl', () => ({
  useTranslations: (ns: string) => (key: string) => `${ns}.${key}`,
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));

import { useLinkInvitation } from '../useLinkInvitation';
import type { StaffPoste } from '@/types/permission.types';

const fetchMock = vi.fn();

function mount(defaultPostes: StaffPoste[] = ['waiter']) {
  return renderHook(() =>
    useLinkInvitation({
      onChanged: vi.fn(),
      onPlanLimit: vi.fn(),
      closeInviteModal: vi.fn(),
      defaultPostes,
    }),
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

/** Lot 4 B : le poste coche par defaut vient de l'etablissement, plus d'une constante. */
describe('postes coches par defaut', () => {
  it('etat initial : les postes par defaut passes', () => {
    const { result } = mount(['crew']);
    expect(result.current.postes).toEqual(['crew']);
  });

  it('temoin negatif : sans choix particulier, le serveur', () => {
    const { result } = mount();
    expect(result.current.postes).toEqual(['waiter']);
  });

  it('apres une creation reussie, les postes reviennent au defaut passe', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ url: 'https://x/y', whatsappUrl: 'https://wa.me/?text=y' }), {
        status: 200,
      }),
    );
    const { result } = mount(['crew']);
    act(() => result.current.setPostes(['crew', 'manager']));
    await act(async () => {
      await result.current.handleCreate();
    });
    expect(result.current.postes).toEqual(['crew']);
  });
});
