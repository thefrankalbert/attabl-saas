// @vitest-environment happy-dom
import React, { useEffect, useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import { DetailsSection } from '../establishment/DetailsSection';
import type { OnboardingData } from '../types';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
afterEach(cleanup);

const onData = vi.fn<(data: OnboardingData) => void>();
const current = () => onData.mock.lastCall![0];

function Harness({ initial }: { initial: Partial<OnboardingData> }) {
  const [data, setData] = useState({
    establishmentType: 'restaurant',
    address: '',
    city: '',
    country: '',
    phone: '',
    tableCount: 10,
    language: 'fr-FR',
    currency: '',
    ...initial,
  } as OnboardingData);
  useEffect(() => onData(data), [data]);
  return <DetailsSection data={data} updateData={(d) => setData((prev) => ({ ...prev, ...d }))} />;
}

function setup(initial: Partial<OnboardingData> = {}) {
  render(
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      <Harness initial={initial} />
    </NextIntlClientProvider>,
  );
}

const country = () => screen.getByRole('combobox', { name: 'Pays' });

function choose(name: string) {
  fireEvent.keyDown(country(), { key: 'ArrowDown' });
  fireEvent.keyDown(screen.getByRole('option', { name }), { key: 'Enter' });
}

describe("DetailsSection : choix du pays a l'inscription", () => {
  it('aucun pays ni devise choisis d avance', () => {
    setup();
    expect(country()).toHaveTextContent(fr.onboarding.countryPlaceholder);
    expect(screen.getByText(fr.onboarding.currencyPlaceholder)).toBeInTheDocument();
  });

  it.each([
    ['Cameroun', 'XAF'],
    ['Burkina Faso', 'XOF'],
  ])('%s donne %s', (name, currency) => {
    setup();
    choose(name);
    expect(current()).toMatchObject({ country: name, countryConfirmed: true, currency });
  });

  it('changer de pays change de franc CFA, mais garde un euro choisi', () => {
    setup({ country: 'Burkina Faso', currency: 'XOF' });
    choose('Cameroun');
    expect(current().currency).toBe('XAF');
    cleanup();
    setup({ country: 'Burkina Faso', currency: 'EUR' });
    choose('Cameroun');
    expect(current().currency).toBe('EUR');
  });

  it('pays hors liste : saisie libre, devise a choisir', () => {
    setup({ country: 'Burkina Faso', currency: 'XOF' });
    choose(fr.onboarding.countryOther);
    expect(current()).toMatchObject({ country: '', currency: '' });
    fireEvent.change(screen.getByLabelText(fr.onboarding.countryOtherLabel), {
      target: { value: 'Mauritanie' },
    });
    expect(current().country).toBe('Mauritanie');
  });

  it('reprise avec un pays hors liste : la saisie est montree', () => {
    setup({ country: 'Mauritanie', currency: 'XOF' });
    expect(country()).toHaveTextContent(fr.onboarding.countryOther);
    expect(screen.getByLabelText(fr.onboarding.countryOtherLabel)).toHaveValue('Mauritanie');
  });

  it('ancien brouillon hors liste : choisir la devise confirme le pays, on ne redemande plus', () => {
    setup({ country: 'Mauritanie', currency: '' });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Devise' }), { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('option', { name: fr.onboarding.currencyXofOption }), {
      key: 'Enter',
    });
    expect(current()).toMatchObject({
      country: 'Mauritanie',
      currency: 'XOF',
      countryConfirmed: true,
    });
  });

  it('pays de la liste tape a la main : reconnu et affiche a la reprise', () => {
    setup({ country: 'senegal', currency: 'XOF' });
    expect(country()).toHaveTextContent('S\u00e9n\u00e9gal');
  });

  it('noms affiches sans apostrophe typographique', () => {
    setup();
    fireEvent.keyDown(country(), { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: "C\u00f4te d'Ivoire" })).toBeInTheDocument();
  });
});
