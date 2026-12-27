// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { logger } from '@/lib/logger';

vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const PREFIX = "Failed to register a ServiceWorker for scope ('https://a.example.com/'): ";

async function registerRejecting(reason: unknown) {
  vi.stubEnv('NODE_ENV', 'production');
  const register = vi.fn(() => Promise.reject(reason));
  Object.defineProperty(navigator, 'serviceWorker', { value: { register }, configurable: true });
  const { RegisterSW } = await import('../RegisterSW');
  render(<RegisterSW />);
  await act(async () => {});
  expect(register).toHaveBeenCalled();
}

describe('RegisterSW: registration failure', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  it.each([
    ['SecurityError', new DOMException('The operation is insecure.', 'SecurityError')],
    ['crawler refusal', new Error('Rejected')],
    [
      'Chrome network',
      new TypeError(`${PREFIX}An unknown error occurred when fetching the script.`),
    ],
    [
      'Chrome network, no period',
      new TypeError(`${PREFIX}An unknown error occurred when fetching the script`),
    ],
    ['Safari network', new TypeError('Script https://a.example.com/sw.js load failed')],
  ])('stays silent on a browser refusal (%s)', async (_name, reason) => {
    await registerRejecting(reason);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it.each([
    [
      'MIME type',
      new DOMException("The script has an unsupported MIME type ('text/html').", 'SecurityError'),
    ],
    [
      'Safari MIME type',
      new DOMException('MIME Type is not a JavaScript MIME type', 'SecurityError'),
    ],
    [
      'CSP',
      new DOMException(
        "Failed to register a ServiceWorker: The provided scriptURL ('/sw.js') violates the Content Security Policy.",
        'SecurityError',
      ),
    ],
    [
      'redirect',
      new DOMException(
        'The script resource is behind a redirect, which is disallowed.',
        'SecurityError',
      ),
    ],
    [
      '404',
      new TypeError(
        `${PREFIX}A bad HTTP response code (404) was received when fetching the script.`,
      ),
    ],
    [
      '500',
      new TypeError(
        `${PREFIX}A bad HTTP response code (500) was received when fetching the script.`,
      ),
    ],
    ['broken script', new TypeError(`${PREFIX}ServiceWorker script evaluation failed`)],
  ])('still warns when sw.js is at fault (%s)', async (_name, reason) => {
    await registerRejecting(reason);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});
