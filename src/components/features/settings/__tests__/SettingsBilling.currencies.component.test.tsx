// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { Tabs } from '@/components/ui/tabs';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels, type MemberRights } from '@/lib/permissions';
import type { SettingsFormValues } from '@/hooks/useSettingsData';
import SettingsBilling from '../SettingsBilling';

// Monnaies acceptees (puces) et interrupteurs de taxes : la monnaie de base ne
// se retire jamais, les autres se cochent et se decochent, un taux n'apparait
// que si son interrupteur est allume.

vi.mock('@/components/admin/settings/PaymentMethodsSettings', () => ({
  PaymentMethodsSettings: () => null,
}));
vi.mock('@/components/admin/settings/ExportDataSettings', () => ({
  ExportDataSettings: () => null,
}));

function Harness() {
  const form = useForm<SettingsFormValues>({
    defaultValues: {
      currency: 'XAF',
      supportedCurrencies: ['XAF'],
      enableTax: false,
    } as SettingsFormValues,
  });
  return (
    <Tabs value="billing">
      <SettingsBilling form={form} t={(k) => k} initialPaymentMethods={[]} currencyLocked={false} />
      <output data-testid="valeurs">{JSON.stringify(form.watch('supportedCurrencies'))}</output>
    </Tabs>
  );
}

function renderBilling() {
  const member: MemberRights = { postes: ['manager'] };
  render(
    <PermissionsProvider postes={member.postes} levels={getEffectiveLevels(member)}>
      <Harness />
    </PermissionsProvider>,
  );
}

afterEach(cleanup);

describe('SettingsBilling - monnaies et taxes', () => {
  it('la monnaie de base est cochee et ne peut pas etre retiree', () => {
    renderBilling();
    const base = screen.getByRole('button', { name: 'currencyXAF' });
    expect(base).toBeDisabled();
    expect(base).toHaveAttribute('data-state', 'on');
    // temoin negatif : une autre monnaie est decochee et libre
    const other = screen.getByRole('button', { name: 'currencyEUR' });
    expect(other).toBeEnabled();
    expect(other).toHaveAttribute('data-state', 'off');
  });

  it('cocher puis decocher une monnaie met a jour la liste', () => {
    renderBilling();
    fireEvent.click(screen.getByRole('button', { name: 'currencyEUR' }));
    expect(JSON.parse(screen.getByTestId('valeurs').textContent ?? '[]')).toEqual(['XAF', 'EUR']);
    fireEvent.click(screen.getByRole('button', { name: 'currencyEUR' }));
    expect(JSON.parse(screen.getByTestId('valeurs').textContent ?? '[]')).toEqual(['XAF']);
  });

  it('le taux de TVA n apparait que si l interrupteur est allume', () => {
    renderBilling();
    expect(screen.queryByLabelText('vatRate')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'enableVat' }));
    expect(screen.getByLabelText('vatRate')).toBeInTheDocument();
  });
});
