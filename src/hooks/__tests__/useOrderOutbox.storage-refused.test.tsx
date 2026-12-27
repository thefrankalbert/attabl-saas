// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { logger } from '@/lib/logger';
import { useOrderOutbox } from '../useOrderOutbox';

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const unhandled: unknown[] = [];
const record = (reason: unknown) => void unhandled.push(reason);

describe('useOrderOutbox: IndexedDB refused by the browser', () => {
  afterEach(() => {
    cleanup();
    unhandled.length = 0;
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    ['online', true, 'SecurityError', []],
    ['offline', false, 'SecurityError', []],
    [
      'online',
      true,
      'UnknownError',
      ['Order outbox drain failed', 'Order outbox listRejected failed'],
    ],
    ['offline', false, 'UnknownError', ['Order outbox listRejected failed']],
  ])('%s, %s %s: rejection handled, expected reports', async (_name, onLine, error, reports) => {
    vi.stubGlobal('indexedDB', {
      open: () => {
        throw new DOMException('denied', error);
      },
    });
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(onLine);
    process.on('unhandledRejection', record);

    const { result } = renderHook(() => useOrderOutbox());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });

    process.off('unhandledRejection', record);
    expect(unhandled).toEqual([]);
    expect(result.current.pending).toBe(0);
    const sent = vi.mocked(logger.error).mock.calls.map(([message]) => message);
    expect(sent.sort()).toEqual(reports);
  });
});
