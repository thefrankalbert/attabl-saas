// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const mockAction = vi.fn();
vi.mock('@/app/actions/qr-orders', () => ({
  actionMarkQrReprinted: (...args: unknown[]) => mockAction(...args),
}));
const perms = { postes: ['owner'] as string[] };
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { useMarkQrReprinted } from '../useMarkQrReprinted';

const TOKENS = { 'table-1': 'signed' };

beforeEach(() => {
  vi.clearAllMocks();
  perms.postes = ['owner'];
  mockAction.mockResolvedValue({ success: true });
});

describe('useMarkQrReprinted (D5)', () => {
  it('proprietaire: un export de QR signes eteint le drapeau, une seule fois', async () => {
    const { result } = renderHook(() => useMarkQrReprinted('tenant-1', 'table-1', TOKENS));
    result.current.onBatch?.();
    result.current.onSingle?.();
    await waitFor(() => expect(mockAction).toHaveBeenCalledTimes(1));
    expect(mockAction).toHaveBeenCalledWith('tenant-1');
  });

  it('temoin: un serveur n appelle jamais l action', () => {
    perms.postes = ['waiter'];
    const { result } = renderHook(() => useMarkQrReprinted('tenant-1', 'table-1', TOKENS));
    result.current.onBatch?.();
    expect(mockAction).not.toHaveBeenCalled();
  });

  it('aucun QR signe (secret absent ou table non signee): pas de rappel', () => {
    const { result } = renderHook(() => useMarkQrReprinted('tenant-1', 'table-2', {}));
    expect(result.current.onSingle).toBeUndefined();
    expect(result.current.onBatch).toBeUndefined();
  });

  it('echec serveur: on reessaie au prochain export', async () => {
    mockAction.mockResolvedValueOnce({ success: false, error: 'x' });
    const { result } = renderHook(() => useMarkQrReprinted('tenant-1', undefined, TOKENS));
    result.current.onBatch?.();
    await waitFor(() => expect(mockAction).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    await waitFor(() => {
      result.current.onBatch?.();
      expect(mockAction).toHaveBeenCalledTimes(2);
    });
  });
});
