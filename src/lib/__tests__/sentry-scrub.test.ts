import { describe, it, expect } from 'vitest';

import {
  scrubBreadcrumb,
  scrubEventUrls,
  scrubServerEvent,
  scrubTokenFromUrl,
} from '../sentry-scrub';

const TOKEN = 'ab12'.repeat(16);

describe('scrubTokenFromUrl (audit PR #550, M1)', () => {
  it('fragment #t= : la valeur est retiree', () => {
    const out = scrubTokenFromUrl(`https://attabl.com/auth/accept-invite#t=${TOKEN}`);
    expect(out).toBe('https://attabl.com/auth/accept-invite#t=[Filtered]');
    expect(out).not.toContain(TOKEN);
  });

  it('lien testeur /beta/retours?code= : le code est retire, le chemin reste', () => {
    const out = scrubTokenFromUrl('https://attabl.com/beta/retours?code=secret-groupe-12345&x=1');
    expect(out).toBe('https://attabl.com/beta/retours?code=[Filtered]&x=1');
  });

  it('ancien lien ?token= : la valeur est retiree, les autres parametres restent', () => {
    const out = scrubTokenFromUrl(`/auth/accept-invite?lang=fr&token=${TOKEN}&x=1`);
    expect(out).toBe('/auth/accept-invite?lang=fr&token=[Filtered]&x=1');
  });

  it('lien de recuperation ?token_hash= : la valeur est retiree (audit 2026-12-13, M-1)', () => {
    const out = scrubTokenFromUrl(
      `https://attabl.com/auth/callback?token_hash=${TOKEN}&type=recovery`,
    );
    expect(out).toBe('https://attabl.com/auth/callback?token_hash=[Filtered]&type=recovery');
    expect(out).not.toContain(TOKEN);
  });

  it('cle du QR et adresse encodee dans une autre adresse', () => {
    expect(scrubTokenFromUrl(`/a#access_token=${TOKEN}&refresh_token=${TOKEN}&x=1`)).toBe(
      '/a#access_token=[Filtered]&refresh_token=[Filtered]&x=1',
    );
    expect(scrubTokenFromUrl(`https://x.attabl.com/menu?table=4&k=${TOKEN}`)).toBe(
      'https://x.attabl.com/menu?table=4&k=[Filtered]',
    );
    expect(scrubTokenFromUrl(`/login?redirect=%2Fa%3Ftoken%3D${TOKEN}%26x%3D1&y=2`)).toBe(
      '/login?redirect=%2Fa%3Ftoken%3D[Filtered]%26x%3D1&y=2',
    );
  });

  it('temoin negatif : une adresse sans jeton reste intacte', () => {
    for (const url of [
      'https://attabl.com/auth/accept-invite',
      '/auth/accept-invite?suite=google',
      'https://attabl.com/login#section',
      'https://attabl.com/menu?table=12&format=pdf',
    ]) {
      expect(scrubTokenFromUrl(url)).toBe(url);
    }
  });
});

describe('scrubBreadcrumb', () => {
  it('fil d Ariane de navigation : from et to nettoyes', () => {
    const out = scrubBreadcrumb({
      category: 'navigation',
      data: {
        from: `/auth/accept-invite#t=${TOKEN}`,
        to: '/auth/accept-invite',
      },
    });
    expect(JSON.stringify(out)).not.toContain(TOKEN);
    expect(out.data).toEqual({
      from: '/auth/accept-invite#t=[Filtered]',
      to: '/auth/accept-invite',
    });
  });

  it('temoin negatif : un fil d Ariane sans jeton ou sans data est inchange', () => {
    const plain = { category: 'navigation', data: { from: '/a', to: '/b' } };
    expect(scrubBreadcrumb(plain)).toEqual(plain);
    const bare: { category: string; data?: Record<string, unknown> } = { category: 'ui.click' };
    expect(scrubBreadcrumb(bare)).toEqual(bare);
  });
});

describe('scrubEventUrls', () => {
  it('request.url, Referer, fils d Ariane et spans : aucun jeton ne subsiste', () => {
    const event = {
      request: {
        url: `https://attabl.com/auth/accept-invite#t=${TOKEN}`,
        headers: { Referer: `https://attabl.com/x?token=${TOKEN}`, 'User-Agent': 'ua' },
      },
      breadcrumbs: [{ category: 'navigation', data: { from: `/a#t=${TOKEN}`, to: '/a' } }],
      spans: [{ data: { 'http.url': `https://attabl.com/api?token=${TOKEN}` } }],
    };
    const out = scrubEventUrls(event);
    expect(JSON.stringify(out)).not.toContain(TOKEN);
    expect(out.request.headers['User-Agent']).toBe('ua');
  });

  it('temoin negatif : un evenement sans jeton est rendu equivalent', () => {
    const event = {
      request: { url: 'https://attabl.com/menu', headers: { Referer: 'https://attabl.com/' } },
      breadcrumbs: [{ category: 'navigation', data: { from: '/a', to: '/b' } }],
    };
    expect(scrubEventUrls(event)).toEqual(event);
  });
});

describe('scrubServerEvent (evenements serveur et edge, controle #637 M-A)', () => {
  it("request.url, referer, query_string et fil d'Ariane sont nettoyes", () => {
    const out = scrubServerEvent({
      request: {
        url: `https://attabl.com/auth/callback?token_hash=${TOKEN}&code=${TOKEN}&type=recovery`,
        headers: { Referer: `https://attabl.com/x?token_hash=${TOKEN}&code=${TOKEN}` },
        query_string: `token_hash=${TOKEN}&code=${TOKEN}`,
      },
      breadcrumbs: [{ data: { url: `/a?code=${TOKEN}` } }],
    });
    expect(JSON.stringify(out)).not.toContain(TOKEN);
    expect(out.request?.url).toBe(
      'https://attabl.com/auth/callback?token_hash=[Filtered]&code=[Filtered]&type=recovery',
    );
  });

  it('transaction : les spans sont nettoyes', () => {
    const out = scrubServerEvent({ spans: [{ data: { 'http.url': `/a?token_hash=${TOKEN}` } }] });
    expect(JSON.stringify(out)).not.toContain(TOKEN);
  });

  it('valeur undefined, date et boucle : rien ne leve, le jeton est retire', () => {
    const date = new Date(0);
    const data: Record<string, unknown> = {
      vide: undefined,
      nul: null,
      date,
      url: `/a?t=${TOKEN}`,
    };
    data.boucle = data;
    const out = scrubServerEvent({ request: undefined, breadcrumbs: [{ data }] });
    const sortie = out.breadcrumbs?.[0].data;
    expect(sortie).toMatchObject({ vide: undefined, nul: null, date, url: '/a?t=[Filtered]' });
    expect(sortie?.boucle).toBe(sortie);
  });

  it('code source des piles et objets vivants intacts, en-tete de l envoi nettoye', () => {
    const vivant = { url: `/a?t=${TOKEN}` };
    const frame = { context_line: 'a;t=1', pre_context: ['b;t=2'], post_context: ['c;t=3'] };
    const event = {
      request: undefined,
      sdkProcessingMetadata: {
        vivant,
        dynamicSamplingContext: { transaction: `GET /a?t=${TOKEN}` },
      },
      exception: {
        values: [
          {
            value: `GET /a?token=${TOKEN} a echoue`,
            stacktrace: { frames: [{ ...frame, filename: `https://attabl.com/a?token=${TOKEN}` }] },
          },
        ],
      },
    };
    const out = scrubServerEvent(event);
    expect(out.sdkProcessingMetadata.vivant).toBe(vivant);
    expect(out.sdkProcessingMetadata.dynamicSamplingContext).toEqual({
      transaction: 'GET /a?t=[Filtered]',
    });
    expect(out.exception.values[0].value).toBe('GET /a?token=[Filtered] a echoue');
    expect(out.exception.values[0].stacktrace.frames[0]).toEqual({
      ...frame,
      filename: 'https://attabl.com/a?token=[Filtered]',
    });
  });

  it('transaction v11 : le referer range en liste est nettoye (trace, spans, fil)', () => {
    const data = {
      'http.request.header.referer': [`https://attabl.com/a?token=${TOKEN}`],
      imbrique: { liste: [{ url: `/x#t=${TOKEN}` }] },
      'http.response.status_code': 200,
    };
    const out = scrubServerEvent({
      contexts: { trace: { data } },
      spans: [{ data }],
      breadcrumbs: [{ data }],
    });
    const attendu = {
      'http.request.header.referer': ['https://attabl.com/a?token=[Filtered]'],
      imbrique: { liste: [{ url: '/x#t=[Filtered]' }] },
      'http.response.status_code': 200,
    };
    expect(out.contexts?.trace?.data).toEqual(attendu);
    expect(out.spans?.[0].data).toEqual(attendu);
    expect(out.breadcrumbs?.[0].data).toEqual(attendu);
  });

  it('temoin negatif : une adresse sans jeton reste intacte', () => {
    const event = {
      request: {
        url: 'https://attabl.com/menu?table=12',
        headers: { referer: 'https://attabl.com/menu?format=pdf' },
      },
      breadcrumbs: [{ data: { url: '/menu?table=12' } }],
    };
    expect(scrubServerEvent(event)).toEqual(event);
  });
});

describe('scrubServerEvent: en-tetes, transaction, spans (revue securite #637, B-a et B-b)', () => {
  it('liste blanche: cookie, authorization et tout en-tete inconnu retires, en-tetes surs gardes', () => {
    const out = scrubServerEvent({
      request: {
        headers: {
          Cookie: 'sb=secret',
          AUTHORIZATION: 'Bearer secret',
          'user-agent': 'x',
          accept: 'text/html',
          'X-Custom-Secret': 's3cret',
          'X-Forwarded-For': '203.0.113.7',
        },
      },
    });
    expect(out.request?.headers).toEqual({ 'user-agent': 'x', accept: 'text/html' });
  });

  it('nettoie le nom de transaction et la description des spans', () => {
    const out = scrubServerEvent({
      transaction: `GET /auth/callback?token_hash=${TOKEN}`,
      spans: [{ description: `GET /x?code=${TOKEN}` }, { description: 'SELECT 1' }],
    });
    expect(JSON.stringify(out)).not.toContain(TOKEN);
    expect(out.spans?.[1].description).toBe('SELECT 1');
  });

  it('temoin negatif : un nom de route normal reste intact', () => {
    const event = { transaction: 'GET /sites/[site]/menu', spans: [{ description: 'GET /menu' }] };
    expect(scrubServerEvent(event)).toEqual(event);
  });
});

describe('scrubServerEvent: code OAuth, url.full, contexts, corps et cookies (recheck #637, C-1 et C-2)', () => {
  it('masque code (OAuth/PKCE) et nettoie url.full, http.target, contexts.trace.data et span.data', () => {
    const out = scrubServerEvent({
      request: { url: `https://attabl.com/auth/callback?code=${TOKEN}&state=ok` },
      contexts: {
        trace: {
          data: {
            'url.full': `https://attabl.com/a?code=${TOKEN}`,
            'http.target': `/a?token_hash=${TOKEN}`,
          },
        },
      },
      spans: [{ data: { 'url.full': `/b?code=${TOKEN}`, 'http.target': `/b?code=${TOKEN}` } }],
    });
    expect(JSON.stringify(out)).not.toContain(TOKEN);
    expect(out.request?.url).toBe('https://attabl.com/auth/callback?code=[Filtered]&state=ok');
  });

  it('retire request.data et request.cookies', () => {
    const out = scrubServerEvent({
      request: { data: { password: 'hunter2' }, cookies: { sb: 'secret' } },
    });
    expect(out.request?.data).toBe('[Filtered]');
    expect(out.request?.cookies).toEqual({});
    expect(JSON.stringify(out)).not.toContain('hunter2');
  });

  it('temoin negatif : sans corps ni cookies, rien n est ajoute', () => {
    const event = { request: { url: 'https://attabl.com/menu' } };
    expect(scrubServerEvent(event)).toEqual(event);
  });
});

describe('scrubServerEvent: toutes les valeurs texte (push review #637, MEDIUM)', () => {
  it('url.query sans ? initial: jeton masque, x=1 garde', () => {
    const out = scrubServerEvent({ spans: [{ data: { 'url.query': 'token_hash=abc&x=1' } }] });
    expect(out.spans?.[0].data?.['url.query']).toBe('token_hash=[Filtered]&x=1');
  });

  it('cle inconnue de span.data et de contexts.trace.data: ?code= masque', () => {
    const out = scrubServerEvent({
      spans: [{ data: { 'ma.cle.inconnue': '/a?code=zzz' } }],
      contexts: { trace: { data: { autre: '/b?token_hash=zzz', http_fragment: 't=zzz' } } },
    });
    expect(JSON.stringify(out)).not.toContain('zzz');
  });

  it('temoin negatif : valeurs sans jeton et non texte intactes', () => {
    const data = { 'url.query': 'x=1&y=2', n: 42, route: '/menu' };
    expect(scrubServerEvent({ spans: [{ data }] }).spans?.[0].data).toEqual(data);
  });
});
