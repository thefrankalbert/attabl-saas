import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  buildActivationUrl,
  buildActivationWhatsAppUrl,
  buildContactWhatsAppUrl,
  buildInviteUrl,
  buildInviteWhatsAppText,
  buildInviteWhatsAppUrl,
} from '../invite-whatsapp';

const TOKEN = 'a'.repeat(64);

afterEach(() => vi.unstubAllEnvs());

describe('buildInviteUrl', () => {
  it('met le jeton dans le fragment #t=, jamais en ?token=', () => {
    const url = buildInviteUrl(TOKEN, 'https://attabl.com/');
    expect(url).toBe(`https://attabl.com/auth/accept-invite#t=${TOKEN}`);
    expect(url).not.toContain('?token=');
  });
  it('prend l origine de NEXT_PUBLIC_APP_URL par defaut', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://staging.attabl.com');
    expect(buildInviteUrl(TOKEN)).toBe(`https://staging.attabl.com/auth/accept-invite#t=${TOKEN}`);
  });
});

describe('buildInviteWhatsAppUrl', () => {
  const url = buildInviteUrl(TOKEN, 'https://attabl.com');

  it('texte avec prenom, ASCII seulement', () => {
    const text = buildInviteWhatsAppText(url, 'Jardin', 'Awa');
    expect(text).toBe(`Bonjour Awa, rejoignez l'equipe de Jardin sur ATTABL : ${url}`);
    expect(/^[\x20-\x7e]*$/.test(text)).toBe(true);
  });
  it('texte sans prenom', () => {
    expect(buildInviteWhatsAppText(url, 'Jardin', null)).toBe(
      `Bonjour, rejoignez l'equipe de Jardin sur ATTABL : ${url}`,
    );
    expect(buildInviteWhatsAppText(url, 'Jardin', '   ')).toMatch(/^Bonjour, /);
  });
  it('lien wa.me sans numero, texte encode', () => {
    const wa = buildInviteWhatsAppUrl(url, 'Jardin', 'Awa');
    expect(wa.startsWith('https://wa.me/?text=')).toBe(true);
    expect(decodeURIComponent(wa.slice('https://wa.me/?text='.length))).toBe(
      buildInviteWhatsAppText(url, 'Jardin', 'Awa'),
    );
    // Le # du fragment est encode: il ne coupe pas le texte de WhatsApp.
    expect(wa).not.toContain('#t=');
  });
});

describe('buildContactWhatsAppUrl', () => {
  it('chiffres seuls a partir d un numero avec separateurs', () => {
    expect(buildContactWhatsAppUrl('+226 70.12-34 56')).toBe('https://wa.me/22670123456');
  });
  it('rien quand il n y a pas de numero exploitable', () => {
    expect(buildContactWhatsAppUrl(null)).toBeNull();
    expect(buildContactWhatsAppUrl('1234')).toBeNull();
    expect(buildContactWhatsAppUrl('')).toBeNull();
  });
  it('F6 : un numero sans indicatif ne fait pas un lien wa.me qui n aboutit pas', () => {
    expect(buildContactWhatsAppUrl('70123456')).toBeNull();
    // Temoin positif : le meme numero avec indicatif donne un lien.
    expect(buildContactWhatsAppUrl('+22670123456')).toBe('https://wa.me/22670123456');
  });
});

/**
 * Le lien d'activation confie a WhatsApp (decision D5): une fois encode dans
 * l'URL wa.me, le jeton doit rester dans le FRAGMENT `#t=`, jamais dans une
 * query string (journaux d'acces, Referer, apercu de lien).
 */
function tokenStaysInFragment(waUrl: string, token: string): boolean {
  const text = new URL(waUrl).searchParams.get('text') ?? '';
  const link = text.match(/https?:\/\/\S+/)?.[0];
  if (!link) return false;
  const parsed = new URL(link);
  return (
    parsed.hash === `#t=${token}` &&
    !parsed.search.includes(token) &&
    !parsed.pathname.includes(token)
  );
}

describe('buildActivationUrl / buildActivationWhatsAppUrl', () => {
  it('met le jeton dans le fragment #t= de /auth/activation', () => {
    expect(buildActivationUrl(TOKEN, 'https://attabl.com/')).toBe(
      `https://attabl.com/auth/activation#t=${TOKEN}`,
    );
  });

  it('une fois encode dans wa.me, le jeton reste dans le fragment', () => {
    const wa = buildActivationWhatsAppUrl(
      buildActivationUrl(TOKEN, 'https://attabl.com'),
      'Le Jardin',
      'Awa',
    );
    expect(wa.startsWith('https://wa.me/?text=')).toBe(true);
    expect(tokenStaysInFragment(wa, TOKEN)).toBe(true);
    // Le fragment n'est pas decode en query par wa.me: `#` est encode (%23).
    expect(wa).toContain('%23t%3D');
  });

  it('temoin negatif: un jeton en query fait echouer la verification', () => {
    const wa = buildActivationWhatsAppUrl(
      `https://attabl.com/auth/activation?t=${TOKEN}`,
      'Le Jardin',
    );
    expect(tokenStaysInFragment(wa, TOKEN)).toBe(false);
  });

  it('message ASCII, sans le prenom si absent', () => {
    const wa = buildActivationWhatsAppUrl(
      buildActivationUrl(TOKEN, 'https://attabl.com'),
      'Jardin',
    );
    const text = new URL(wa).searchParams.get('text') ?? '';
    expect(text.startsWith('Bonjour, votre restaurant Jardin')).toBe(true);
    expect(/^[\x20-\x7E]*$/.test(text)).toBe(true);
  });
});
