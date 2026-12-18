// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import type { TeamSize } from '@/lib/establishment-types';
import { Tabs } from '@/components/ui/tabs';
import SettingsIdentity from '../SettingsIdentity';
import type { SettingsFormValues } from '@/hooks/useSettingsData';

vi.mock('next-intl', () => ({
  useLocale: () => 'fr-FR',
  useTranslations: () => (k: string) => k,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock('@/hooks/useSegmentTerms', () => ({
  useSegmentTerms: () => new Proxy({}, { get: (_t, k) => String(k) }),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('../SettingsEstablishmentDetails', () => ({ default: () => null }));
vi.mock('@/components/shared/ImageUpload', () => ({ default: () => null }));

const t = (k: string) => k;

function Harness({
  customDomain,
  teamSize,
  establishmentType,
}: {
  customDomain?: string | null;
  teamSize?: TeamSize;
  establishmentType?: string;
}) {
  const form = useForm<SettingsFormValues>({
    defaultValues: { name: 'Chez Awa', teamSize, establishmentType } as SettingsFormValues,
  });
  return (
    <Tabs value="identity">
      <output data-testid="type">{form.watch('establishmentType') ?? ''}</output>
      <output data-testid="team-size">{form.watch('teamSize') ?? ''}</output>
      <output data-testid="team-size-dirty">
        {String(form.formState.dirtyFields.teamSize === true)}
      </output>
      <SettingsIdentity
        form={form}
        tenant={{ slug: 'chezawa', custom_domain: customDomain ?? null }}
        logoPreview={null}
        saving={false}
        t={t}
      />
    </Tabs>
  );
}

describe('SettingsIdentity - custom domain is a request (C-083)', () => {
  it('offers to REQUEST the typed domain, with the current address, and no save button', () => {
    render(<Harness />);
    const input = screen.getByPlaceholderText('domainPlaceholder');
    fireEvent.change(input, { target: { value: 'menu.chezawa.com' } });

    const link = screen.getByRole('link', { name: /domainRequest/ });
    const href = decodeURIComponent(link.getAttribute('href') ?? '');
    expect(href.startsWith('mailto:support@attabl.com')).toBe(true);
    expect(href).toContain('chezawa.attabl.com -> menu.chezawa.com');
    expect(screen.queryByRole('button', { name: 'save' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'remove' })).not.toBeInTheDocument();
  });

  it('asks nothing when the domain typed is already the active one', () => {
    render(<Harness customDomain="menu.chezawa.com" />);
    expect(screen.queryByRole('link', { name: /domainRequest/ })).not.toBeInTheDocument();
  });
});

describe('SettingsIdentity : types et taille de l equipe (lot 4 B)', () => {
  const historiques = ['typeRetail', 'typeBoutique', 'typePharmacy', 'typeSalon'];

  it('les trois nouveaux types sont proposes, aucun type historique', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('combobox', { name: 'establishmentType' }));
    for (const key of ['typeStreet', 'typeBakery', 'typeDarkKitchen']) {
      expect(screen.getByRole('option', { name: key })).toBeInTheDocument();
    }
    for (const key of historiques) {
      expect(screen.queryByRole('option', { name: key })).not.toBeInTheDocument();
    }
  });

  it('un compte pharmacie voit son type, le garde, et peut y revenir avant d enregistrer', () => {
    render(<Harness establishmentType="pharmacy" />);
    const select = screen.getByRole('combobox', { name: 'establishmentType' });
    expect(select).toHaveTextContent('typePharmacy');
    expect(screen.getByTestId('type')).toHaveTextContent('pharmacy');

    fireEvent.click(select);
    expect(screen.queryByRole('option', { name: 'typeSalon' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'typeHotel' }));
    fireEvent.click(select);
    fireEvent.click(screen.getByRole('option', { name: 'typePharmacy' }));
    expect(screen.getByTestId('type')).toHaveTextContent('pharmacy');
  });

  it('un clic sur "8 ou plus" enregistre 8+ dans le formulaire, marque comme modifie', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('radio', { name: 'teamSize8plus' }));
    expect(screen.getByTestId('team-size')).toHaveTextContent('8+');
    expect(screen.getByTestId('team-size-dirty')).toHaveTextContent('true');
  });

  it('temoin negatif : recliquer la tranche choisie ne la decoche pas', () => {
    render(<Harness teamSize="3-7" />);
    fireEvent.click(screen.getByRole('radio', { name: 'teamSize37' }));
    expect(screen.getByTestId('team-size')).toHaveTextContent('3-7');
  });
});
