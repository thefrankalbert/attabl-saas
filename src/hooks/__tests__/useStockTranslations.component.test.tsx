// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import frMessages from '@/messages/fr-FR.json';
import enMessages from '@/messages/en-US.json';
import { SegmentFamilyProvider } from '@/contexts/SegmentFamilyContext';
import { useStockTranslations } from '../useStockTranslations';

vi.mock('@/contexts/TenantContext', () => ({ useTenant: () => ({ tenant: null }) }));

/** Chemins des messages qui attendent un mot de stock ({stockItem}, {stockItems}...). */
function stockKeys(node: unknown, path: string[] = []): string[] {
  if (typeof node === 'string') return node.includes('{stockItem') ? [path.join('.')] : [];
  return Object.entries(node as object).flatMap(([k, v]) => stockKeys(v, [...path, k]));
}

function renderAll(locale: 'fr-FR' | 'en-US', type: string): string[] {
  const messages = locale === 'fr-FR' ? frMessages : enMessages;
  const keys = stockKeys(messages);
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <NextIntlClientProvider locale={locale} messages={messages}>
      <SegmentFamilyProvider establishmentType={type}>{children}</SegmentFamilyProvider>
    </NextIntlClientProvider>
  );
  const roots = [...new Set(keys.map((k) => k.split('.')[0] ?? ''))];
  return roots.flatMap((root) => {
    const { result } = renderHook(() => useStockTranslations(root), { wrapper });
    return keys
      .filter((k) => k.startsWith(`${root}.`))
      .map((k) =>
        result.current(k.slice(root.length + 1), {
          count: 2,
          total: 2,
          counted: 1,
          percent: 50,
          date: 'x',
          from: 'kg',
          to: 'g',
          names: 'x',
          item: 'x',
          items: 'x',
        }),
      );
  });
}

describe('mots du stock selon le segment', () => {
  for (const [locale, food, neutral] of [
    ['fr-FR', /ingrédient/i, /article/i],
    ['en-US', /ingredient/i, /item/i],
  ] as const) {
    it(`${locale}: la boutique et le salon lisent "article", le restaurant "ingredient"`, () => {
      for (const type of ['retail', 'salon']) {
        for (const text of renderAll(locale, type)) {
          expect(text).toMatch(neutral);
          expect(text).not.toMatch(food);
          expect(text).not.toContain('{');
        }
      }
      for (const text of renderAll(locale, 'restaurant')) expect(text).toMatch(food);
    });
  }

  it('garde des phrases francaises justes apres une apostrophe', () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <NextIntlClientProvider locale="fr-FR" messages={frMessages}>
        <SegmentFamilyProvider establishmentType="retail">{children}</SegmentFamilyProvider>
      </NextIntlClientProvider>
    );
    const { result } = renderHook(() => useStockTranslations('inventory'), { wrapper });
    expect(result.current('editIngredient')).toBe("Modifier l'article");
    expect(result.current('addProductsFirst')).toBe("Ajoutez d'abord des articles");
  });
});
