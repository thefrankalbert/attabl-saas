// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import { LaunchSummaryCard } from '../launch/LaunchSummaryCard';
import type { OnboardingData } from '../types';

afterEach(cleanup);

function setup(establishmentType: string) {
  render(
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      <LaunchSummaryCard
        data={
          {
            tenantName: 'Chez Awa',
            establishmentType,
            city: 'Ouaga',
            logoUrl: '',
          } as OnboardingData
        }
        accentColor="#000000"
        completedItems={[]}
      />
    </NextIntlClientProvider>,
  );
}

describe('LaunchSummaryCard : libelle du type (lot 4 B)', () => {
  it('cuisine sans salle : libelle traduit', () => {
    setup('dark_kitchen');
    expect(screen.getByText(/Cuisine sans salle/)).toBeInTheDocument();
  });

  it('temoin negatif : la valeur brute n apparait pas', () => {
    setup('dark_kitchen');
    expect(screen.queryByText(/dark_kitchen/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Dark_kitchen/)).not.toBeInTheDocument();
  });

  it('fast-food : "Fast-food" et non "Fastfood"', () => {
    setup('fastfood');
    expect(screen.getByText(/Fast-food/)).toBeInTheDocument();
  });

  it('type inconnu : retombe sur "Autre"', () => {
    setup('pharmacy');
    expect(screen.getByText(/Autre/)).toBeInTheDocument();
  });
});
