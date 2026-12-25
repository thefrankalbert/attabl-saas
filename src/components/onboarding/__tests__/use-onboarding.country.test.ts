// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

import { useOnboarding } from '@/components/onboarding/use-onboarding';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

async function resume(data: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.startsWith('/api/onboarding/state')
        ? json({ tenantId: 't1', tenantSlug: 'a', tenantName: 'Chez Awa', step: 4, data })
        : json({ success: true }),
    ),
  );
  const hook = renderHook(() => useOnboarding());
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  return hook;
}

const draft = {
  _phase: 2,
  _subScreen: 1,
  tenantName: 'Chez Awa',
  menuItems: [{ name: 'Ndole', price: 3000, category: 'Plats' }],
};

describe('useOnboarding : pays obligatoire', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('reprise plus loin sans pays : retour a l ecran Adresse, la carte est gardee', async () => {
    const { result } = await resume({ ...draft, country: '', currency: '' });
    expect(result.current.screenKey).toBe('details');
    expect(result.current.error).toBe('countryRequired');
    expect(result.current.data.menuItems).toEqual(draft.menuItems);

    act(() => result.current.goNext());
    expect(result.current.screenKey).toBe('details');

    act(() => result.current.updateData({ country: 'Cameroun', currency: 'XAF' }));
    act(() => result.current.goNext());
    expect(result.current.screenKey).not.toBe('details');
  });

  it('temoin : reprise avec un pays, la position est gardee', async () => {
    const { result } = await resume({ ...draft, country: 'Cameroun', currency: 'XAF' });
    expect(result.current.screenKey).toBe('menu');
    expect(result.current.error).toBeNull();
  });

  const arrow = () =>
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    });

  it.each(['radio', 'radiogroup', 'tab'])(
    'fleche droite sur un choix (%s) : l ecran ne change pas',
    async (role) => {
      const { result } = await resume({ ...draft, country: 'Cameroun', currency: 'XAF' });
      const before = result.current.screenKey;
      const list = document.createElement('div');
      list.setAttribute('role', role === 'tab' ? 'tablist' : 'group');
      const item = list.appendChild(document.createElement('button'));
      item.setAttribute('role', role);
      document.body.appendChild(list);
      act(() => {
        item.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      });
      expect(result.current.screenKey).toBe(before);
      // Temoin : la meme fleche hors du choix change bien d'ecran.
      act(() => {
        document.body.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
        );
      });
      expect(result.current.screenKey).not.toBe(before);
      list.remove();
    },
  );

  it('fleche droite : lit le pays a jour, dans les deux sens', async () => {
    const { result } = await resume({ ...draft, country: '', currency: '' });
    act(() => result.current.updateData({ country: 'Cameroun', currency: 'XAF' }));
    act(() => result.current.updateData({ country: '', currency: '' }));
    arrow();
    expect(result.current.screenKey).toBe('details');
    act(() => result.current.updateData({ country: 'Cameroun', currency: 'XAF' }));
    arrow();
    expect(result.current.screenKey).not.toBe('details');
  });

  it('lancement sans pays (bouton suivant du navigateur) : retour a l ecran Adresse, rien envoye', async () => {
    const { result } = await resume({ ...draft, country: 'Cameroun', currency: 'XAF' });
    act(() => result.current.updateData({ country: '' }));
    await act(() => result.current.completeOnboarding());
    expect(result.current.screenKey).toBe('details');
    expect(result.current.error).toBe('countryRequired');
    const urls = vi.mocked(fetch).mock.calls.map(([url]) => String(url));
    expect(urls.some((url) => url.includes('/complete'))).toBe(false);
  });
});
