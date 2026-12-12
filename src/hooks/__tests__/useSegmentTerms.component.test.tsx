// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import frMessages from '@/messages/fr-FR.json';
import { SegmentFamilyProvider } from '@/contexts/SegmentFamilyContext';
import { TenantProvider } from '@/contexts/TenantContext';
import type { Tenant } from '@/types/admin.types';
import { useSegmentTerms } from '../useSegmentTerms';

function Probe() {
  return <p data-testid="mots">{useSegmentTerms().items}</p>;
}

function wrap(children: React.ReactNode) {
  return (
    <NextIntlClientProvider locale="fr-FR" messages={frMessages}>
      {children}
    </NextIntlClientProvider>
  );
}

describe('useSegmentTerms: admin (sans TenantProvider) et vitrine', () => {
  it('admin, boutique: Articles', () => {
    render(
      wrap(
        <SegmentFamilyProvider establishmentType="retail">
          <Probe />
        </SegmentFamilyProvider>,
      ),
    );
    expect(screen.getByTestId('mots')).toHaveTextContent('Articles');
  });

  it('temoin admin, restaurant: Articles', () => {
    render(
      wrap(
        <SegmentFamilyProvider establishmentType="restaurant">
          <Probe />
        </SegmentFamilyProvider>,
      ),
    );
    expect(screen.getByTestId('mots')).toHaveTextContent('Articles');
  });

  it('vitrine: le TenantProvider reste prioritaire', () => {
    render(
      wrap(
        <SegmentFamilyProvider establishmentType="restaurant">
          <TenantProvider
            slug="demo"
            tenantId="t1"
            tenant={{ establishment_type: 'retail' } as unknown as Tenant}
          >
            <Probe />
          </TenantProvider>
        </SegmentFamilyProvider>,
      ),
    );
    expect(screen.getByTestId('mots')).toHaveTextContent('Articles');
  });
});
