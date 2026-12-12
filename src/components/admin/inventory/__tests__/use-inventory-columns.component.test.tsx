// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, renderHook, screen, cleanup } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import { useInventoryColumns } from '../use-inventory-columns';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <NextIntlClientProvider locale="fr-FR" messages={messages}>
    {children}
  </NextIntlClientProvider>
);

describe('useInventoryColumns', () => {
  afterEach(cleanup);

  it('nomme la colonne "Article", sans parametre ICU brut', () => {
    const { result } = renderHook(
      () => useInventoryColumns('XAF', vi.fn(), vi.fn(), vi.fn(), false),
      { wrapper },
    );
    const header = result.current[0].header as (ctx: unknown) => React.ReactNode;
    const column = { getIsSorted: () => false, toggleSorting: vi.fn() };
    render(<>{header({ column })}</>, { wrapper });

    expect(screen.getByRole('button')).toHaveTextContent('Article');
    expect(document.body.textContent).not.toContain('{');
  });
});
