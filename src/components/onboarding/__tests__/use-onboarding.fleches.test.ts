// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

import { useOnboarding } from '@/components/onboarding/use-onboarding';

// Constat du 2026-12-23 (lot 05): une fleche droite pressee sur le curseur de zoom de la boite
// de recadrage du logo faisait passer a l'ecran suivant derriere la boite, qui disparaissait.

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('useOnboarding - fleches du clavier', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.startsWith('/api/onboarding/state')
          ? jsonResponse({
              tenantId: 't1',
              tenantSlug: 'chez-awa',
              tenantName: 'Chez Awa',
              step: 1,
              data: { _phase: 1, _subScreen: 0, tenantName: 'Chez Awa' },
            })
          : jsonResponse({ success: true }),
      ),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  async function load() {
    const hook = renderHook(() => useOnboarding());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    return hook;
  }

  function press(target: Element): void {
    act(() => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
  }

  it('fleche droite sur la page: ecran suivant', async () => {
    const hook = await load();
    const before = hook.result.current.screenKey;
    press(document.body);
    expect(hook.result.current.screenKey).not.toBe(before);
  });

  it.each(['dialog', 'slider'])('fleche droite dans un element role=%s: on reste', async (role) => {
    const hook = await load();
    const before = hook.result.current.screenKey;
    const el = document.createElement('div');
    el.setAttribute('role', role);
    document.body.appendChild(el);
    press(el);
    expect(hook.result.current.screenKey).toBe(before);
  });
});
