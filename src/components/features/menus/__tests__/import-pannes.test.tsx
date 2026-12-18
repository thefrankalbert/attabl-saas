// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, renderHook, act, cleanup, fireEvent } from '@testing-library/react';

// Une panne pendant un import doit toujours donner un message et rendre la main.

const toast = vi.fn();
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));

import { useImportPost, IMPORT_TIMEOUT_MS } from '@/hooks/useImportPost';
import SupplierImportExcel from '@/components/features/inventory/SupplierImportExcel';
import { useMenuImportPDF } from '../useMenuImportPDF';

afterEach(() => {
  cleanup();
  toast.mockClear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const reply = (status: number, body: string) => vi.fn(async () => new Response(body, { status }));

async function post(fetchMock: unknown) {
  vi.stubGlobal('fetch', fetchMock);
  const { result } = renderHook(() => useImportPost());
  return result.current('/api/x', new FormData(), 'fallback');
}

describe('envoi d un import: chaque panne a son message', () => {
  it.each([
    ['reseau coupe', vi.fn(async () => Promise.reject(new TypeError('failed'))), 'network'],
    ['500 en JSON', reply(500, '{"error":"Erreur serveur"}'), 'server'],
    ['504 en HTML', reply(504, '<html>timeout</html>'), 'server'],
    ['200 non JSON', reply(200, '<html>login</html>'), 'server'],
    ['200 "null"', reply(200, 'null'), 'server'],
    ['413 en texte', reply(413, 'Request Entity Too Large'), 'tooLarge'],
    ['refus sans texte', reply(400, '{}'), 'fallback'],
    ['refus explique', reply(403, '{"error":"Offre insuffisante"}'), 'Offre insuffisante'],
  ])('%s', async (_nom, fetchMock, title) => {
    const response = await post(fetchMock);
    expect(response.ok).toBe(false);
    expect(toast).toHaveBeenCalledWith({ title, variant: 'destructive' });
  });

  it('serveur muet: abandon apres le delai', async () => {
    vi.useFakeTimers();
    const pending = post(
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_ok, ko) => init.signal?.addEventListener('abort', () => ko(new Error()))),
      ),
    );
    await vi.advanceTimersByTimeAsync(IMPORT_TIMEOUT_MS);
    expect((await pending).ok).toBe(false);
    expect(toast).toHaveBeenCalledWith({ title: 'timeout', variant: 'destructive' });
  });

  it('temoin: reponse correcte, aucun message', async () => {
    const response = await post(reply(200, '{"success":true}'));
    expect(response).toEqual({ ok: true, data: { success: true } });
    expect(toast).not.toHaveBeenCalled();
  });
});

describe('fenetres d import: la main est rendue', () => {
  it('Excel: le bouton redevient cliquable', async () => {
    vi.stubGlobal('fetch', reply(502, 'Bad Gateway'));
    const { container } = render(
      <SupplierImportExcel onImportComplete={vi.fn()} onCancel={vi.fn()} />,
    );
    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [new File(['x'], 'f.xlsx')] },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'importExcel' }));
    });
    expect(screen.getByRole('button', { name: 'importExcel' })).toBeEnabled();
    expect(toast).toHaveBeenCalledWith({ title: 'server', variant: 'destructive' });
  });

  it('PDF: retour a l envoi du fichier', async () => {
    vi.stubGlobal('fetch', reply(500, 'oops'));
    const { result } = renderHook(() =>
      useMenuImportPDF({
        menus: [{ id: 'm1' }] as unknown as Parameters<typeof useMenuImportPDF>[0]['menus'],
        onImportComplete: vi.fn(),
      }),
    );
    act(() => result.current.handleFileSelect(new File(['x'], 'carte.pdf')));
    await act(async () => {
      await result.current.handleExtract();
    });
    expect(result.current.step).toBe('upload');
    expect(toast).toHaveBeenCalledWith({ title: 'server', variant: 'destructive' });
  });
});
