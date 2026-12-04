// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { Tabs } from '@/components/ui/tabs';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels, type MemberRights } from '@/lib/permissions';
import type { SettingsFormValues } from '@/hooks/useSettingsData';
import SettingsBilling from '../SettingsBilling';

// Lot 2 (S2) : l'heure de la journee de service decide de ce que la caisse lit.
// La changer demande `settings.edit` ET `reports.money` : sans les rapports
// d'argent, la liste est desactivee et une phrase dit pourquoi.

vi.mock('@/components/admin/settings/PaymentMethodsSettings', () => ({
  PaymentMethodsSettings: () => null,
}));
vi.mock('@/components/admin/settings/ExportDataSettings', () => ({
  ExportDataSettings: () => null,
}));

function Harness({ currencyLocked = false }: { currencyLocked?: boolean }) {
  const form = useForm<SettingsFormValues>({
    defaultValues: { serviceDayStartHour: 6 } as SettingsFormValues,
  });
  return (
    <Tabs value="billing">
      <SettingsBilling
        form={form}
        t={(k) => k}
        initialPaymentMethods={[]}
        currencyLocked={currencyLocked}
      />
    </Tabs>
  );
}

function renderAs(
  overrides: NonNullable<MemberRights['permission_overrides']>,
  currencyLocked = false,
) {
  const member: MemberRights = { postes: ['manager'], permission_overrides: overrides };
  render(
    <PermissionsProvider postes={member.postes} levels={getEffectiveLevels(member)}>
      <Harness currencyLocked={currencyLocked} />
    </PermissionsProvider>,
  );
}

afterEach(cleanup);

describe('SettingsBilling - journee de service', () => {
  it('sans reports.money : la liste est desactivee et la raison est ecrite', () => {
    renderAs({ 'reports.money': false });
    expect(screen.getByRole('combobox', { name: 'serviceDayStart' })).toBeDisabled();
    expect(screen.getByText('serviceDayNeedsMoney')).toBeInTheDocument();
  });

  it('temoin : avec reports.money (gerant par defaut), la liste est active, sans phrase', () => {
    renderAs({});
    expect(screen.getByRole('combobox', { name: 'serviceDayStart' })).toBeEnabled();
    expect(screen.queryByText('serviceDayNeedsMoney')).toBeNull();
  });
});

describe('SettingsBilling - devise figee (D7)', () => {
  it('des commandes existent : la devise est grisee et la raison est ecrite', () => {
    renderAs({}, true);
    expect(screen.getByRole('combobox', { name: 'currency' })).toBeDisabled();
    expect(screen.getByText('currencyLocked')).toBeInTheDocument();
  });

  it('temoin : sans commande, la devise reste modifiable', () => {
    renderAs({}, false);
    expect(screen.getByRole('combobox', { name: 'currency' })).toBeEnabled();
    expect(screen.queryByText('currencyLocked')).toBeNull();
  });
});
