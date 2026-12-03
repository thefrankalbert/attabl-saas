// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));

import { FrozenAccessPanel } from '../FrozenAccessPanel';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <NextIntlClientProvider locale="fr-FR" messages={messages}>
    {children}
  </NextIntlClientProvider>
);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  toast.mockReset();
});

function setup() {
  render(<FrozenAccessPanel trialEnded exportUntil="2026-12-10T00:00:00Z" />, { wrapper });
  return screen.getByRole('button', { name: /commandes/i });
}

describe('FrozenAccessPanel - export', () => {
  it('refus 403 ou 429: un message, aucun fichier enregistre (temoin: 200 en enregistre un)', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    for (const status of [403, 429]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"error":"x"}', { status })));
      fireEvent.click(setup());
      await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
      expect(click).not.toHaveBeenCalled();
      toast.mockReset();
      document.body.innerHTML = '';
    }

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('csv', {
          status: 200,
          headers: { 'content-disposition': 'attachment; filename="resto-commandes.csv"' },
        }),
      ),
    );
    fireEvent.click(setup());
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(toast).not.toHaveBeenCalled();
  });
});
