import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { generateKeyPairSync, verify } from 'node:crypto';
import { ServiceError } from '@/services/errors';

const { logger } = vi.hoisted(() => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
vi.mock('@/lib/logger', () => ({ logger }));

const { revokeAppleAuthorization } = await import('@/lib/auth/apple-revocation');

const SUB = '000123.abcdef0123456789abcdef0123456789.1234';
const CODE = 'c1234-code-secret';
const REFRESH = 'r1234-refresh-secret';
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

const idToken = (sub: string) =>
  `h.${Buffer.from(JSON.stringify({ sub })).toString('base64url')}.s`;
const reply = (status: number, body?: unknown) =>
  new Response(body === undefined ? '' : JSON.stringify(body), { status });
const tokenOk = (sub = SUB) =>
  reply(200, {
    access_token: 'a1234-access-secret',
    refresh_token: REFRESH,
    id_token: idToken(sub),
    expires_in: 3600,
    token_type: 'Bearer',
  });

const fetchMock = vi.fn();
const call = () => revokeAppleAuthorization({ code: CODE, expectedSubs: [SUB] });
const form = (n: number) => new URLSearchParams(fetchMock.mock.calls[n][1].body as URLSearchParams);

async function expectCode(code: 'UNAUTHORIZED' | 'INTERNAL') {
  const err = await call().then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ServiceError);
  expect((err as ServiceError).code).toBe(code);
  // Ni requete, ni reponse, ni jeton dans l'erreur.
  expect((err as ServiceError).details).toBeUndefined();
  expect((err as Error).cause).toBeUndefined();
}

describe('revokeAppleAuthorization', () => {
  beforeEach(() => {
    vi.stubEnv('APPLE_TEAM_ID', 'TEAM123456');
    vi.stubEnv('APPLE_SIGNIN_KEY_ID', 'KEY1234567');
    vi.stubEnv('APPLE_SIGNIN_PRIVATE_KEY', PEM);
    vi.stubEnv('APPLE_APP_CLIENT_ID', 'com.example.app');
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    Object.values(logger).forEach((f) => f.mockClear());
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('exchanges the code, then revokes the refresh token, with a verifiable ES256 client_secret', async () => {
    fetchMock.mockResolvedValueOnce(tokenOk()).mockResolvedValueOnce(reply(200));
    await call();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe('https://appleid.apple.com/auth/token');
    expect(fetchMock.mock.calls[1][0]).toBe('https://appleid.apple.com/auth/revoke');
    expect(fetchMock.mock.calls[0][1].headers).toEqual({
      'Content-Type': 'application/x-www-form-urlencoded',
    });
    const t = form(0);
    expect(Object.fromEntries(t)).toMatchObject({
      client_id: 'com.example.app',
      code: CODE,
      grant_type: 'authorization_code',
    });
    expect(t.has('redirect_uri')).toBe(false);
    expect(Object.fromEntries(form(1))).toMatchObject({
      client_id: 'com.example.app',
      token: REFRESH,
      token_type_hint: 'refresh_token',
    });

    const [h, p, sig] = t.get('client_secret')!.split('.');
    expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toEqual({
      alg: 'ES256',
      kid: 'KEY1234567',
    });
    const claims = JSON.parse(Buffer.from(p, 'base64url').toString());
    expect(claims).toMatchObject({
      iss: 'TEAM123456',
      aud: 'https://appleid.apple.com',
      sub: 'com.example.app',
    });
    expect(claims.exp - claims.iat).toBe(300);
    // Signature brute r||s (64 octets), verifiable avec la cle publique.
    expect(Buffer.from(sig, 'base64url')).toHaveLength(64);
    expect(
      verify(
        'sha256',
        Buffer.from(`${h}.${p}`),
        { key: publicKey, dsaEncoding: 'ieee-p1363' },
        Buffer.from(sig, 'base64url'),
      ),
    ).toBe(true);
  });

  it('accepts a key pasted with escaped \\n and shares ONE abort signal between both calls', async () => {
    vi.stubEnv('APPLE_SIGNIN_PRIVATE_KEY', PEM.replace(/\n/g, '\\n'));
    fetchMock.mockResolvedValueOnce(tokenOk()).mockResolvedValueOnce(reply(200));
    await call();
    const signal = fetchMock.mock.calls[0][1].signal;
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(fetchMock.mock.calls[1][1].signal).toBe(signal);
  });

  it('invalid_grant (code expired or already used): UNAUTHORIZED, no revoke', async () => {
    fetchMock.mockResolvedValueOnce(reply(400, { error: 'invalid_grant' }));
    await expectCode('UNAUTHORIZED');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('accepts the sub of any of the account Apple identities', async () => {
    fetchMock
      .mockResolvedValueOnce(tokenOk('000777.second.0000'))
      .mockResolvedValueOnce(reply(200));
    await revokeAppleAuthorization({ code: CODE, expectedSubs: [SUB, '000777.second.0000'] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('id_token without sub: UNAUTHORIZED, no revoke', async () => {
    fetchMock.mockResolvedValueOnce(
      reply(200, {
        refresh_token: REFRESH,
        id_token: `h.${Buffer.from('{}').toString('base64url')}.s`,
      }),
    );
    await expectCode('UNAUTHORIZED');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('sends a form-urlencoded body: special characters in the code stay in ONE parameter', async () => {
    const code = 'a&grant_type=refresh_token&x=+/ é';
    fetchMock.mockResolvedValueOnce(tokenOk()).mockResolvedValueOnce(reply(200));
    await revokeAppleAuthorization({ code, expectedSubs: [SUB] });
    const { body, headers } = fetchMock.mock.calls[0][1];
    expect(headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    expect(body).toBeInstanceOf(URLSearchParams);
    const raw = body.toString();
    expect(raw).not.toContain('a&grant_type'); // le & du code est encode
    expect(form(0).get('code')).toBe(code);
    expect(form(0).getAll('grant_type')).toEqual(['authorization_code']);
  });

  it('invalid_grant: fixed warn, no code, secret, token or raw body in the logs', async () => {
    fetchMock.mockResolvedValueOnce(
      reply(400, { error: 'invalid_grant', error_description: `leak ${CODE} ${REFRESH}` }),
    );
    await expectCode('UNAUTHORIZED');
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith('Revocation Apple : code refuse (invalid_grant)');
    const logs = JSON.stringify(Object.values(logger).flatMap((f) => f.mock.calls));
    for (const s of [CODE, REFRESH, 'leak', 'eyJ', 'BEGIN']) expect(logs).not.toContain(s);
  });

  it('the raw Apple response body is never logged (access_token without refresh_token)', async () => {
    fetchMock.mockResolvedValueOnce(
      reply(200, { access_token: 'a1234-access-secret', id_token: idToken(SUB) }),
    );
    await expectCode('INTERNAL');
    const logs = JSON.stringify(Object.values(logger).flatMap((f) => f.mock.calls));
    expect(logs).not.toContain('a1234-access-secret');
    expect(logs).not.toContain('access_token');
  });

  it('code of another Apple account: UNAUTHORIZED, no revoke', async () => {
    fetchMock.mockResolvedValueOnce(tokenOk('000999.autre.0000'));
    await expectCode('UNAUTHORIZED');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['invalid_client on token', [reply(400, { error: 'invalid_client' })]],
    ['invalid_request on token', [reply(400, { error: 'invalid_request' })]],
    ['unsupported_grant_type on token', [reply(400, { error: 'unsupported_grant_type' })]],
    ['5xx on token', [reply(503, { error: 'server_error' })]],
    ['unreadable body on token', [new Response('<html>', { status: 502 })]],
    [
      'no refresh_token',
      [reply(200, { access_token: 'a', id_token: idToken(SUB), token_type: 'Bearer' })],
    ],
    ['malformed id_token', [reply(200, { refresh_token: REFRESH, id_token: 'abc' })]],
    ['400 on revoke', [tokenOk(), reply(400, { error: 'invalid_client' })]],
    ['5xx on revoke', [tokenOk(), reply(500)]],
  ])('%s: INTERNAL, logged', async (_name, replies) => {
    for (const r of replies) fetchMock.mockResolvedValueOnce(r);
    await expectCode('INTERNAL');
    expect(logger.error).toHaveBeenCalled();
  });

  it('timeout or network failure: INTERNAL', async () => {
    fetchMock.mockRejectedValueOnce(new DOMException('timed out', 'TimeoutError'));
    await expectCode('INTERNAL');
    fetchMock
      .mockReset()
      .mockResolvedValueOnce(tokenOk())
      .mockRejectedValueOnce(new TypeError('fetch failed'));
    await expectCode('INTERNAL');
  });

  it.each([
    'APPLE_TEAM_ID',
    'APPLE_SIGNIN_KEY_ID',
    'APPLE_SIGNIN_PRIVATE_KEY',
    'APPLE_APP_CLIENT_ID',
  ])('missing %s: INTERNAL, no request', async (name) => {
    vi.stubEnv(name, '');
    await expectCode('INTERNAL');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('unreadable private key: INTERNAL, no request', async () => {
    vi.stubEnv('APPLE_SIGNIN_PRIVATE_KEY', 'pas une cle');
    await expectCode('INTERNAL');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('no log ever contains the code, the client_secret or a token, in every failure', async () => {
    const scenarios: (() => void)[] = [
      () => fetchMock.mockResolvedValueOnce(reply(400, { error: 'invalid_client' })),
      () => fetchMock.mockResolvedValueOnce(tokenOk('000999.autre.0000')),
      () =>
        fetchMock
          .mockResolvedValueOnce(tokenOk())
          .mockResolvedValueOnce(reply(400, { error: 'x' })),
      () => fetchMock.mockRejectedValueOnce(new Error(`boom ${CODE} ${REFRESH}`)),
    ];
    for (const prepare of scenarios) {
      fetchMock.mockReset();
      prepare();
      await call().catch(() => {});
    }
    const logs = JSON.stringify(Object.values(logger).flatMap((f) => f.mock.calls));
    for (const secret of [CODE, REFRESH, 'a1234-access-secret', 'boom', 'eyJ', 'BEGIN']) {
      expect(logs).not.toContain(secret);
    }
    // Seuls le statut et le nom d'erreur Apple sont journalises.
    expect(logs).toContain('invalid_client');
  });
});
