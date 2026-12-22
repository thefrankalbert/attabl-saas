// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import { DetailsSection } from '../establishment/DetailsSection';
import type { OnboardingData } from '../types';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

afterEach(cleanup);

function setup(establishmentType: string) {
  render(
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      <DetailsSection
        data={
          {
            establishmentType,
            address: '',
            city: '',
            country: 'Burkina Faso',
            phone: '',
            tableCount: 10,
            language: 'fr-FR',
            currency: 'XOF',
          } as OnboardingData
        }
        updateData={vi.fn()}
      />
    </NextIntlClientProvider>,
  );
}

const header = () => screen.queryByText(fr.onboarding.typeSpecificLabel);

describe('DetailsSection : types sans details (lot 4 B)', () => {
  it('restaurant : l en-tete "options specifiques" et le compteur de tables sont rendus', () => {
    setup('restaurant');
    expect(header()).toBeInTheDocument();
    expect(screen.getByLabelText(fr.onboarding.tableCountLabel)).toBeInTheDocument();
  });

  it('restaurant sans capacite saisie : estimation a 4 places par table (defaut 6)', () => {
    setup('restaurant');
    // 10 tables x 4 places.
    expect(screen.getByDisplayValue('40')).toBeInTheDocument();
  });

  it.each(['street', 'bakery', 'dark_kitchen'])(
    '%s : pas d en-tete vide, pas de compteur de tables',
    (type) => {
      setup(type);
      expect(header()).not.toBeInTheDocument();
      expect(screen.queryByLabelText(fr.onboarding.tableCountLabel)).not.toBeInTheDocument();
    },
  );
});
