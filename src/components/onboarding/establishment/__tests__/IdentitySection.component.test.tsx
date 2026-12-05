// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IdentitySection } from '../IdentitySection';
import type { OnboardingData } from '@/app/onboarding/page';
import fr from '@/messages/fr-FR.json';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) =>
    (fr.onboarding as unknown as Record<string, string>)[key] ?? key,
}));

afterEach(cleanup);

// Radix Select a besoin de ces API que happy-dom ne fournit pas.
Object.assign(Element.prototype, {
  hasPointerCapture: () => false,
  setPointerCapture: () => undefined,
  releasePointerCapture: () => undefined,
  scrollIntoView: () => undefined,
});

const data = {
  tenantName: '',
  establishmentType: 'street',
  teamSize: null,
} as unknown as OnboardingData;

async function openList() {
  render(<IdentitySection data={data} updateData={() => {}} />);
  await userEvent.click(screen.getByRole('combobox', { name: fr.onboarding.stepEstablishment }));
}

describe('IdentitySection - libelles de type', () => {
  it('chaque libelle long laisse passer a la ligne dans une option fluide', async () => {
    await openList();
    const longs = [
      fr.onboarding.typeStreet,
      fr.onboarding.typeBakery,
      fr.onboarding.typeDarkKitchen,
    ];
    for (const label of longs) {
      expect(screen.getByRole('option', { name: label }), label).toBeInTheDocument();
      const text = screen.getAllByText(label).find((el) => el.closest('[role="option"]'));
      expect(text?.className, label).toContain('break-words');
      expect(text?.className, label).toContain('min-w-0');
      expect(text?.className, label).toContain('whitespace-normal');
    }
  });

  it('temoin negatif : un libelle ne force pas une seule ligne', async () => {
    await openList();
    const option = screen.getByRole('option', { name: fr.onboarding.typeRestaurant });
    expect(option.innerHTML).not.toContain('whitespace-nowrap');
  });
});
