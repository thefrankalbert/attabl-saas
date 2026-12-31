// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';

import { useOnboarding } from '@/components/onboarding/use-onboarding';

// Le restaurant a deja des commandes: la base fige sa devise. L'ecran donne une
// phrase claire (cle i18n), jamais le code technique du serveur.

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock('@/components/ui/use-toast', () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

const reponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

afterEach(() => vi.unstubAllGlobals());

describe('useOnboarding - devise figee', () => {
  it('affiche la phrase claire au lancement', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.startsWith('/api/onboarding/complete')
          ? reponse({ error: 'CURRENCY_LOCKED' }, 409)
          : reponse({
              tenantId: 't1',
              tenantSlug: 'chez-awa',
              tenantName: 'Chez Awa',
              step: 5,
              data: { country: 'Burkina Faso', countryConfirmed: true, currency: 'XOF' },
            }),
      ),
    );
    const { result } = renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(() => result.current.completeOnboarding());
    expect(result.current.error).toBe('currencyLocked');
  });
});
