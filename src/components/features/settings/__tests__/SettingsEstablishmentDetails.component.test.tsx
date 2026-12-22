// @vitest-environment happy-dom
import React, { useEffect } from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { useForm, type UseFormReturn } from 'react-hook-form';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import SettingsEstablishmentDetails from '../SettingsEstablishmentDetails';
import type { SettingsFormValues } from '@/hooks/useSettingsData';

afterEach(cleanup);

let lastForm: UseFormReturn<SettingsFormValues> | null = null;

function Harness({ type }: { type: string }) {
  const form = useForm<SettingsFormValues>({
    defaultValues: {
      establishmentType: type,
      establishmentDetails: {},
      tableCount: 24,
    } as SettingsFormValues,
  });
  useEffect(() => {
    lastForm = form;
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

  it('restaurant sans capacite saisie : estimation a 4 places par table (defaut 6)', () => {
    setup('restaurant');
    // 24 tables x 4 places.
    expect(screen.getByDisplayValue('96')).toBeInTheDocument();
  });

  it.each(['street', 'bakery', 'dark_kitchen'])('%s : rendu vide', (type) => {
    const { container } = setup(type);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('SettingsEstablishmentDetails : nombre de chambres', () => {
  it('hotel : le champ chambres est rendu avec la valeur enregistree', () => {
    setup('hotel');
    expect(screen.getByLabelText(fr.onboarding.roomCountLabel)).toHaveValue(24);
  });

  it('hotel : modifier le champ met a jour tableCount', () => {
    setup('hotel');
    fireEvent.change(screen.getByLabelText(fr.onboarding.roomCountLabel), {
      target: { value: '30' },
    });
    expect(lastForm?.getValues('tableCount')).toBe(30);
    expect(lastForm?.formState.dirtyFields.tableCount).toBe(true);
  });

  it('restaurant : pas de champ chambres', () => {
    setup('restaurant');
    expect(screen.queryByLabelText(fr.onboarding.roomCountLabel)).toBeNull();
  });
});
