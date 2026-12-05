// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BillingIntervalToggle } from '../BillingIntervalToggle';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

describe('BillingIntervalToggle', () => {
  it('le groupe porte le nom du choix mensuel ou annuel', () => {
    render(<BillingIntervalToggle value="monthly" onChange={vi.fn()} />);
    expect(
      screen.getByRole('radiogroup', { name: 'subscription.billingIntervalLabel' }),
    ).toBeVisible();
  });

  it('un clic sur l autre echeance appelle onChange (temoin)', () => {
    const onChange = vi.fn();
    render(<BillingIntervalToggle value="monthly" onChange={onChange} />);
    fireEvent.click(screen.getByRole('radio', { name: /subscription\.yearly/ }));
    expect(onChange).toHaveBeenCalledWith('yearly');
  });

  it('un reclic sur le choix actif n envoie pas de valeur vide', () => {
    const onChange = vi.fn();
    render(<BillingIntervalToggle value="monthly" onChange={onChange} />);
    fireEvent.click(screen.getByRole('radio', { name: /subscription\.monthly/ }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
