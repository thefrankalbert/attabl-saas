import { describe, it, expect } from 'vitest';
import { resolveQrFontFamily } from '../font-family';

describe('resolveQrFontFamily', () => {
  it('Geist passe par la variable next/font, avec repli sans empattements', () => {
    const css = resolveQrFontFamily('Geist');
    expect(css.startsWith('var(--font-geist-sans)')).toBe(true);
    expect(css).toContain('sans-serif');
  });

  it('un autre nom est laisse tel quel', () => {
    expect(resolveQrFontFamily('Inter')).toBe('Inter');
  });
});
