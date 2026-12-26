// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { Tabs } from '@/components/ui/tabs';
import type { SettingsFormValues } from '@/hooks/useSettingsData';
import SettingsContact from '../SettingsContact';

vi.mock('next-intl', () => ({ useLocale: () => 'fr-FR' }));
afterEach(cleanup);

function Contact({ country }: { country: string }) {
  const form = useForm<SettingsFormValues>({ defaultValues: { country } });
  return (
    <Tabs value="contact">
      <SettingsContact form={form} t={(key) => key} />
    </Tabs>
  );
}

describe('SettingsContact - country', () => {
  it('keeps an unrecognised name readable and asks to choose', () => {
    render(<Contact country="République du Niger" />);
    expect(screen.getByRole('combobox').textContent).toContain('République du Niger');
    expect(screen.queryByText('countryUnknown')).not.toBeNull();
  });

  it.each([
    ['Niger', 'Niger'],
    ['CM', 'Cameroun'],
  ])('shows "%s" as chosen, with no warning', (stored, label) => {
    render(<Contact country={stored} />);
    expect(screen.getByRole('combobox').textContent).toContain(label);
    expect(screen.queryByText('countryUnknown')).toBeNull();
  });

  it('asks for a country when none is stored', () => {
    render(<Contact country="" />);
    expect(screen.getByRole('combobox').textContent).toContain('countryPlaceholder');
    expect(screen.queryByText('countryUnknown')).toBeNull();
  });
});
