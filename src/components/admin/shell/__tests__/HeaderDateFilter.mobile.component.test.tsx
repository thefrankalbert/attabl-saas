// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/sites/resto/admin',
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams('range=7d'),
}));

import { HeaderDateFilter } from '../HeaderDateFilter';

describe('HeaderDateFilter: mobile', () => {
  it('le declencheur n est jamais cache et porte la periode courante en aria-label', () => {
    render(<HeaderDateFilter />);
    // Nom accessible = "periode, valeur" (le libelle visible est cache sous sm).
    const btn = screen.getByRole('button', { name: 'periodLabel, period7d' });
    expect(btn.className).not.toMatch(/(^|\s)hidden(\s|$)/);
    // Temoin negatif: la valeur seule ne suffit pas a nommer le bouton.
    expect(screen.queryByRole('button', { name: 'period7d' })).not.toBeInTheDocument();
  });
});
