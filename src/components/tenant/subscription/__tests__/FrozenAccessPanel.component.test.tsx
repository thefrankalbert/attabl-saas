// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';

const { toast, buildBillingPdf, save } = vi.hoisted(() => ({
  toast: vi.fn(),
  buildBillingPdf: vi.fn(),
  save: vi.fn(),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('@/lib/billing/export-pdf', () => ({ buildBillingPdf }));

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
  buildBillingPdf.mockReset();
  save.mockReset();
});

function setup(format: 'CSV' | 'PDF' = 'CSV') {
  render(<FrozenAccessPanel trialEnded exportUntil="2026-12-10T00:00:00Z" />, { wrapper });
  return screen.getByRole('button', { name: `Télécharger mes commandes (${format})` });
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

  it('PDF: lit les lignes (format=table), construit le PDF et l enregistre; CSV non touche', async () => {
    const data = { rows: [['CMD-1']], truncated: false, currency: 'XOF' };
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify(data), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    buildBillingPdf.mockResolvedValue({ doc: { save }, filename: 'resto-commandes.pdf' });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    fireEvent.click(setup('PDF'));
    await waitFor(() => expect(save).toHaveBeenCalledWith('resto-commandes.pdf'));
    expect(fetchMock).toHaveBeenCalledWith('/api/billing/export?type=orders&format=table');
    expect(buildBillingPdf.mock.calls[0].slice(0, 2)).toEqual(['orders', data]);
    expect(click).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it('PDF refuse (403): un message, aucun PDF (temoin negatif)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('{"error":"x"}', { status: 403 })),
    );
    fireEvent.click(setup('PDF'));
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    expect(buildBillingPdf).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
});
