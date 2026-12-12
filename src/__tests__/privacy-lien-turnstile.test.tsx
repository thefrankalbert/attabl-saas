import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator } from 'next-intl';
import frFR from '@/messages/fr-FR.json';
import enUS from '@/messages/en-US.json';

const URL_TURNSTILE = 'https://www.cloudflare.com/turnstile-privacy-policy/';
const LANGS = { 'fr-FR': frFR, 'en-US': enUS };

let current: typeof frFR | typeof enUS = frFR;

vi.mock('next-intl/server', () => ({
  getTranslations: async () =>
    createTranslator({ locale: 'fr-FR', messages: current, namespace: 'marketing.privacy' }),
}));

describe.each(Object.entries(LANGS))('lien Turnstile de /privacy (%s)', (_lang, messages) => {
  it('rend un vrai lien externe sur la page, sans balise litterale', async () => {
    current = messages;
    const { default: PrivacyPage } = await import('@/app/(marketing)/privacy/page');
    const html = renderToStaticMarkup(await PrivacyPage());
    const anchor = html.match(/<a [^>]*turnstile-privacy-policy[^>]*>[^<]*<\/a>/);
    expect(anchor?.[0]).toContain(`href="${URL_TURNSTILE}"`);
    expect(anchor?.[0]).toContain('target="_blank"');
    expect(anchor?.[0]).toContain('rel="noopener noreferrer"');
    expect(anchor?.[0]).toContain('>cloudflare.com/turnstile-privacy-policy</a>');
    expect(html).not.toMatch(/&lt;\/?link&gt;/);
  });

  it('temoin negatif: avec t() simple, le texte ne devient pas un lien (t() ne sait pas rendre la balise)', () => {
    const t = createTranslator({
      locale: 'fr-FR',
      messages,
      namespace: 'marketing.privacy',
      onError: () => {},
    });
    const out = t('processors.cloudflare.role', { days: 30 });
    expect(String(out)).not.toContain('turnstile-privacy-policy</a>');
    expect(renderToStaticMarkup(<p>{out}</p>)).not.toContain('<a');
  });
});

describe('boutons natifs du captcha en anglais', () => {
  it('nomment les vrais boutons Réessayer et Annuler de l application iOS', () => {
    const c = findCaptcha(enUS);
    expect(c?.securityCheckFailedNative).toContain('Réessayer');
    expect(c?.securityCheckFailedNative).toContain('Annuler');
    expect(c?.securityCheckSlowNative).toContain('Réessayer');
  });
});

function findCaptcha(o: unknown): Record<string, string> | null {
  if (o && typeof o === 'object') {
    const r = o as Record<string, unknown>;
    if (typeof r.securityCheckFailedNative === 'string') return r as Record<string, string>;
    for (const v of Object.values(r)) {
      const f = findCaptcha(v);
      if (f) return f;
    }
  }
  return null;
}
