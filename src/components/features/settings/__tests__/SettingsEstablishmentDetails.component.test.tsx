// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import SettingsEstablishmentDetails from '../SettingsEstablishmentDetails';
import type { SettingsFormValues } from '@/hooks/useSettingsData';

afterEach(cleanup);

function Harness({ type }: { type: string }) {
  const form = useForm<SettingsFormValues>({
    defaultValues: { establishmentType: type, establishmentDetails: {} } as SettingsFormValues,
  });
  return <SettingsEstablishmentDetails form={form} />;
}

function setup(type: string) {
  return render(
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      <Harness type={type} />
    </NextIntlClientProvider>,
  );
}

describe('SettingsEstablishmentDetails : types sans details (lot 4 B)', () => {
  it('restaurant : la capacite est rendue', () => {
    setup('restaurant');
    expect(screen.getByText(fr.onboarding.totalCapacity)).toBeInTheDocument();
  });

  it.each(['street', 'bakery', 'dark_kitchen'])('%s : rendu vide', (type) => {
    const { container } = setup(type);
    expect(container).toBeEmptyDOMElement();
  });
});
