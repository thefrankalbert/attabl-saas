// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import type { OnboardingData } from '@/app/onboarding/page';
import { TablesStep } from '../TablesStep';

/**
 * Defaut 6 (Le Restaurant, 18/12) : la capacite par defaut etait "2 places" et
 * ne se choisissait pas au clavier. Elle se tape maintenant, 4 places par defaut.
 */
function renderStep(zones: OnboardingData['tableZones']) {
  const updateData = vi.fn();
  render(
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      <TablesStep
        data={{ tableConfigMode: 'complete', tableZones: zones } as OnboardingData}
        updateData={updateData}
      />
    </NextIntlClientProvider>,
  );
  return updateData;
}

const zone = { name: 'Salle', prefix: 'SAL', prefixManual: true, tableCount: 4 };

describe('TablesStep: places par table au clavier (defaut 6)', () => {
  it('sans valeur enregistree, 4 places par defaut', () => {
    renderStep([zone]);
    expect(screen.getByLabelText('Capacité par table')).toHaveValue(4);
  });

  it('se tape au clavier, jusqu a 20', () => {
    const updateData = renderStep([{ ...zone, defaultCapacity: 4 }]);
    fireEvent.change(screen.getByLabelText('Capacité par table'), { target: { value: '12' } });
    const zones = updateData.mock.calls.at(-1)?.[0]?.tableZones;
    expect(zones?.[0]?.defaultCapacity).toBe(12);
  });

  it('temoin: 0 ou plus de 20 ne sont pas enregistres pendant la saisie', () => {
    const updateData = renderStep([{ ...zone, defaultCapacity: 4 }]);
    const input = screen.getByLabelText('Capacité par table');
    fireEvent.change(input, { target: { value: '0' } });
    fireEvent.change(input, { target: { value: '21' } });
    const saved = updateData.mock.calls
      .map((c) => c[0]?.tableZones?.[0]?.defaultCapacity)
      .filter((v) => v !== undefined);
    expect(saved).not.toContain(0);
    expect(saved).not.toContain(21);
  });

  it('la premiere zone et une zone ajoutee partent avec 4 places', () => {
    const updateData = renderStep([]);
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter une zone' }));
    const zones = updateData.mock.calls.at(-1)?.[0]?.tableZones;
    expect(zones?.map((z: { defaultCapacity?: number }) => z.defaultCapacity)).toEqual([4, 4]);
  });
});
