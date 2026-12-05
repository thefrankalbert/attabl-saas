// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('@/components/ui/sidebar', () => ({
  SidebarMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SidebarMenuItem: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SidebarMenuButton: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
}));

import { ShellBrandSwitcher } from '../ShellBrandSwitcher';

describe('ShellBrandSwitcher: troncature voulue', () => {
  it('le nom et le sous-titre portent le marqueur et le nom complet en infobulle', () => {
    render(
      <ShellBrandSwitcher
        tenantName="Restaurant au nom tres long"
        tenantSlug="r"
        subtitle="Ouagadougou"
        userTenants={[]}
        collapsed={false}
      />,
    );
    const name = screen.getByText('Restaurant au nom tres long');
    expect(name).toHaveAttribute('data-troncature-voulue');
    expect(name).toHaveAttribute('title', 'Restaurant au nom tres long');
    expect(screen.getByText('Ouagadougou')).toHaveAttribute('data-troncature-voulue');
  });
});
