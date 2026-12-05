// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { IdentitySection } from '../IdentitySection';
import type { OnboardingData } from '@/app/onboarding/page';
import fr from '@/messages/fr-FR.json';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) =>
    (fr.onboarding as unknown as Record<string, string>)[key] ?? key,
}));

const data = {
  tenantName: '',
  establishmentType: 'street',
  teamSize: null,
} as unknown as OnboardingData;

describe('IdentitySection - cartes de type', () => {
  it('chaque carte laisse son libelle passer a la ligne dans une carte fluide', () => {
    render(<IdentitySection data={data} updateData={() => {}} />);
    const longs = [
      fr.onboarding.typeStreet,
      fr.onboarding.typeBakery,
      fr.onboarding.typeDarkKitchen,
    ];
    for (const label of longs) {
      const button = screen.getByText(label).closest('button');
      expect(button, label).not.toBeNull();
      expect(button?.className).toContain('whitespace-normal');
      expect(button?.className).toContain('min-w-0');
      expect(screen.getByText(label).className).toContain('break-words');
    }
  });

  it('temoin negatif : la carte ne force pas une seule ligne', () => {
    render(<IdentitySection data={data} updateData={() => {}} />);
    const button = screen.getByText(fr.onboarding.typeRestaurant).closest('button');
    expect(button?.className).not.toContain('whitespace-nowrap');
  });
});
