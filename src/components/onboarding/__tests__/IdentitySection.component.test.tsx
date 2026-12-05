// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import { IdentitySection } from '../establishment/IdentitySection';
import type { OnboardingData } from '../types';

afterEach(cleanup);

function setup(over: Partial<OnboardingData> = {}) {
  const updateData = vi.fn();
  render(
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      <IdentitySection
        data={
          { tenantName: 'Chez Awa', establishmentType: 'restaurant', ...over } as OnboardingData
        }
        updateData={updateData}
      />
    </NextIntlClientProvider>,
  );
  return updateData;
}

describe('IdentitySection : type et taille (lot 4 B)', () => {
  it('propose les 9 types, dont les trois nouveaux', () => {
    setup();
    for (const label of [
      'Restaurant',
      'Hôtel',
      'Bar',
      'Café',
      'Fast-food',
      'Vente de rue, food truck',
      'Boulangerie, pâtisserie',
      'Cuisine sans salle',
      'Autre',
    ]) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }
  });

  it('un clic sur Boulangerie enregistre le type bakery', () => {
    const updateData = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Boulangerie, pâtisserie' }));
    expect(updateData).toHaveBeenCalledWith({ establishmentType: 'bakery' });
  });

  it('un clic sur "3 à 7" enregistre la tranche 3-7', () => {
    const updateData = setup();
    fireEvent.click(screen.getByRole('radio', { name: '3 à 7' }));
    expect(updateData).toHaveBeenCalledWith({ teamSize: '3-7' });
  });

  it('temoin negatif : recliquer la tranche choisie n appelle pas updateData avec une valeur vide', () => {
    const updateData = setup({ teamSize: '3-7' });
    fireEvent.click(screen.getByRole('radio', { name: '3 à 7' }));
    expect(updateData).not.toHaveBeenCalled();
  });

  it('la tranche choisie est marquee, les autres non', () => {
    setup({ teamSize: '8+' });
    expect(screen.getByRole('radio', { name: '8 ou plus' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '1 ou 2' })).not.toBeChecked();
  });
});
