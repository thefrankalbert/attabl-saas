// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));

import { LaunchSummaryCard } from '../launch/LaunchSummaryCard';
import type { OnboardingData } from '@/app/onboarding/page';

function renderWith(partial: Partial<OnboardingData>): void {
  render(
    <LaunchSummaryCard
      data={
        {
          tenantName: 'Le Maquis',
          establishmentType: 'hotel',
          city: '',
          ...partial,
        } as OnboardingData
      }
      accentColor="#000000"
      completedItems={[]}
    />,
  );
}

describe('LaunchSummaryCard: type et ville', () => {
  it('affiche le type traduit et la ville a preciser, jamais la valeur brute', () => {
    renderWith({ establishmentType: 'hotel', city: '' });
    expect(screen.getByText(/typeHotel/)).toBeInTheDocument();
    expect(screen.getByText(/cityNotSet/)).toBeInTheDocument();
    // Temoin negatif: la valeur technique "hotel" ne s'affiche plus seule.
    expect(screen.queryByText(/^hotel\b/)).not.toBeInTheDocument();
  });

  it('ville renseignee: la ville remplace la mention a preciser', () => {
    renderWith({ establishmentType: 'restaurant', city: 'Ouagadougou' });
    expect(screen.getByText(/typeRestaurant/)).toHaveTextContent('Ouagadougou');
    expect(screen.queryByText(/cityNotSet/)).not.toBeInTheDocument();
  });
});
