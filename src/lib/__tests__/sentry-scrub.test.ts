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
    expect(scrubBreadcrumb(bare)).toBe(bare);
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
