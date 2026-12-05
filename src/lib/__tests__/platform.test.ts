import { describe, it, expect } from 'vitest';
import { detectPlatform, isIosSafari } from '../platform';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36';
const MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15';

describe('detectPlatform', () => {
  it('reconnait iPhone, iPad et iPod', () => {
    expect(detectPlatform(IPHONE)).toBe('ios');
    expect(detectPlatform('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)')).toBe('ios');
    expect(detectPlatform('Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X)')).toBe(
      'ios',
    );
  });

  it('reconnait iPadOS qui se declare en Macintosh grace aux points tactiles', () => {
    expect(detectPlatform(MAC, { maxTouchPoints: 5 })).toBe('ios');
    expect(detectPlatform('Mozilla/5.0', { platform: 'MacIntel', maxTouchPoints: 5 })).toBe('ios');
  });

  it('un vrai Mac reste other', () => {
    expect(detectPlatform(MAC)).toBe('other');
    expect(detectPlatform(MAC, { maxTouchPoints: 0 })).toBe('other');
  });

  it('reconnait Android', () => {
    expect(detectPlatform(ANDROID)).toBe('android');
  });

  it('ordinateur ou UA vide: other', () => {
    expect(detectPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('other');
    expect(detectPlatform('')).toBe('other');
  });
});

describe('isIosSafari', () => {
  it('accepte Safari iPhone et iPad', () => {
    expect(isIosSafari(IPHONE)).toBe(true);
    expect(isIosSafari(MAC)).toBe(true);
  });

  it('refuse les navigateurs integres (WhatsApp, Instagram, Facebook, Messenger, TikTok, Line, Snapchat)', () => {
    const webview =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
    expect(isIosSafari(webview)).toBe(false);
    expect(isIosSafari(`${webview} WhatsApp/24.2.0 Safari/604.1`)).toBe(false);
    expect(isIosSafari(`${webview} GSA/320.0.0 Mobile/15E148 Safari/604.1`)).toBe(false);
    expect(isIosSafari(`${IPHONE} Instagram 330.0.0`)).toBe(false);
    expect(isIosSafari(`${IPHONE} [FBAN/FBIOS;FBAV/450.0]`)).toBe(false);
    expect(isIosSafari(`${IPHONE} Messenger`)).toBe(false);
    expect(isIosSafari(`${IPHONE} TikTok_33.0`)).toBe(false);
    expect(isIosSafari(`${IPHONE} Line/14.0`)).toBe(false);
    expect(isIosSafari(`${IPHONE} Snapchat/12.0`)).toBe(false);
  });

  it('refuse les navigateurs tiers iOS et les UA sans Safari', () => {
    expect(isIosSafari(`${IPHONE} CriOS/126.0`)).toBe(false);
    expect(isIosSafari(`${IPHONE} FxiOS/127.0`)).toBe(false);
    expect(isIosSafari('')).toBe(false);
  });
});
