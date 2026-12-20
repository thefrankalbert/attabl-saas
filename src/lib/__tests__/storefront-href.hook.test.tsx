// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import type { ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { renderHook } from '@testing-library/react';
import { StorefrontPreviewContext, useStorefrontHref } from '@/lib/storefront-href';

const SLUG = 'chez-awa';

function visit(pathname: string) {
  window.history.pushState({}, '', pathname);
}

function Probe({ path }: { path: string }) {
  const href = useStorefrontHref(SLUG);
  return <a href={href(path)}>x</a>;
}

afterEach(() => visit('/'));

describe('useStorefrontHref', () => {
  it('rend la forme longue cote serveur, meme sur l hote du restaurant', () => {
    visit('/menu');
    expect(renderToString(<Probe path="/menu" />)).toContain('href="/sites/chez-awa/menu"');
  });

  it('passe a la forme courte apres hydratation sur l hote du restaurant', () => {
    visit('/cart');
    const { result } = renderHook(() => useStorefrontHref(SLUG));
    expect(result.current('/menu?table=4&k=abc')).toBe('/menu?table=4&k=abc');
    expect(result.current()).toBe('/');
  });

  it('garde la forme longue sur le domaine principal (temoin negatif)', () => {
    visit('/sites/chez-awa/menu');
    const { result } = renderHook(() => useStorefrontHref(SLUG));
    expect(result.current('/cart')).toBe('/sites/chez-awa/cart');
    expect(result.current()).toBe('/sites/chez-awa');
  });

  it.each(['', null])(
    'slug %j sur le domaine principal: jamais de /sites/ ni de forme devinee',
    (slug) => {
      visit('/sites/radisson/menu');
      const { result } = renderHook(() => useStorefrontHref(slug));
      expect(result.current('/menu')).toBe('/menu');
      expect(result.current()).toBe('/');
      expect(result.current('/menu')).not.toContain('/sites/');
    },
  );

  it('reste long dans l apercu d onboarding', () => {
    visit('/cart');
    const wrapper = ({ children }: { children: ReactNode }) => (
      <StorefrontPreviewContext.Provider value={true}>{children}</StorefrontPreviewContext.Provider>
    );
    const { result } = renderHook(() => useStorefrontHref(SLUG), { wrapper });
    expect(result.current('/menu')).toBe('/sites/chez-awa/menu');
  });
});
