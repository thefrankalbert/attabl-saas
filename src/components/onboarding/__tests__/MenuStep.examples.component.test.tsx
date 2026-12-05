// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent } from '@testing-library/react';

import { MenuStep } from '@/components/onboarding/MenuStep';
import type { OnboardingData } from '@/app/onboarding/page';

/**
 * Exemples de plats en un clic (addExample): remplissent la premiere ligne
 * vide, sinon ajoutent une ligne (plafond 10). Proposes en XOF/XAF seulement
 * (les prix sont en FCFA).
 */

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

const CATEGORY = 'categorySuggestions.starters';

function rendre(overrides: Partial<OnboardingData> = {}) {
  const updateData = vi.fn();
  render(
    <MenuStep
      data={
        {
          establishmentType: 'restaurant',
          menuItems: [],
          currency: 'XOF',
          ...overrides,
        } as OnboardingData
      }
      updateData={updateData}
    />,
  );
  return updateData;
}

const lignes = () => screen.getAllByPlaceholderText('articleNamePlaceholder');
// Comparaison de chaine plutot qu'une RegExp construite (regle Semgrep detect-non-literal-regexp).
const exemple = (cle: string) =>
  screen.getByRole('button', { name: (accessibleName) => accessibleName.includes(cle) });
const dernierMenu = (updateData: ReturnType<typeof vi.fn>) =>
  (updateData.mock.calls.at(-1)?.[0] as Partial<OnboardingData>).menuItems;

describe('MenuStep - exemples de plats (addExample)', () => {
  it('remplit la premiere ligne vide, sans en ajouter une', () => {
    const updateData = rendre();
    fireEvent.click(screen.getByRole('button', { name: CATEGORY }));
    expect(lignes()).toHaveLength(1);

    fireEvent.click(exemple('menuExamples.caesarSalad'));

    expect(lignes()).toHaveLength(1);
    expect(lignes()[0]).toHaveValue('menuExamples.caesarSalad');
    expect(dernierMenu(updateData)).toEqual([
      expect.objectContaining({
        name: 'menuExamples.caesarSalad',
        price: 7500,
        category: CATEGORY,
      }),
    ]);
  });

  it('ajoute une ligne quand aucune n est vide', () => {
    const updateData = rendre();
    fireEvent.click(screen.getByRole('button', { name: CATEGORY }));
    fireEvent.click(exemple('menuExamples.caesarSalad'));
    fireEvent.click(exemple('menuExamples.beefCarpaccio'));

    expect(lignes()).toHaveLength(2);
    expect(dernierMenu(updateData)).toHaveLength(2);
  });

  it('temoin negatif: aucun exemple en EUR', () => {
    rendre({ currency: 'EUR' });
    fireEvent.click(screen.getByRole('button', { name: CATEGORY }));
    expect(screen.queryByText('menuExamplesLabel')).not.toBeInTheDocument();
  });

  it('temoin negatif: plus d exemples quand la categorie a deja 10 plats', () => {
    rendre({
      menuItems: Array.from({ length: 10 }, (_, i) => ({
        name: `Plat ${i}`,
        price: 1000,
        category: CATEGORY,
      })),
    });
    expect(lignes()).toHaveLength(10);
    expect(screen.queryByText('menuExamplesLabel')).not.toBeInTheDocument();
  });
});
