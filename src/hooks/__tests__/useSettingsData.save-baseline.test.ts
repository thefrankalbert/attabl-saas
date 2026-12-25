// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useSettingsData, type SettingsTenant } from '../useSettingsData';

// After a successful save the "save changes" bar must disappear: what was just
// saved becomes the new baseline (form fields AND the notification sound).
// Before the fix it stayed on screen after every save (live test 2026-11-14).

const updateSettings = vi.fn();
vi.mock('@/app/actions/tenant-settings', () => ({
  actionUpdateTenantSettings: (fd: FormData) => updateSettings(fd),
}));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

const tenant = {
  id: 't1',
  slug: 'demo',
  name: 'Resto',
  primary_color: '#000000',
  secondary_color: '#FFFFFF',
  currency: 'XOF',
  notification_sound_id: 'classic-bell',
} as SettingsTenant;

describe('useSettingsData: baseline after save', () => {
  beforeEach(() => updateSettings.mockReset());

  it('clears the unsaved state once the server confirms the save', async () => {
    updateSettings.mockResolvedValue({ success: true });
    const { result } = renderHook(() => useSettingsData(tenant));

    act(() => {
      result.current.form.setValue('name', 'Resto Ouaga', { shouldDirty: true });
      result.current.setSelectedSoundId('simple-ding');
    });
    expect(result.current.hasUnsavedChanges).toBe(true);

    await act(async () => {
      await result.current.onSubmit(result.current.form.getValues());
    });

    expect(updateSettings).toHaveBeenCalledTimes(1);
    expect(result.current.hasUnsavedChanges).toBe(false);
    expect(result.current.form.getValues('name')).toBe('Resto Ouaga');
  });

  it('keeps the unsaved state when the server refuses the save', async () => {
    updateSettings.mockResolvedValue({ success: false, error: 'refus' });
    const { result } = renderHook(() => useSettingsData(tenant));

    act(() => {
      result.current.form.setValue('name', 'Resto Ouaga', { shouldDirty: true });
    });
    await act(async () => {
      await result.current.onSubmit(result.current.form.getValues());
    });

    expect(result.current.hasUnsavedChanges).toBe(true);
  });

  it('sends the room count (tableCount) for a hotel only', async () => {
    updateSettings.mockResolvedValue({ success: true });
    const hotel = { ...tenant, establishment_type: 'hotel', table_count: 24 } as SettingsTenant;
    const { result } = renderHook(() => useSettingsData(hotel));
    act(() => {
      result.current.form.setValue('tableCount', 30, { shouldDirty: true });
    });
    await act(async () => {
      await result.current.onSubmit(result.current.form.getValues());
    });
    expect((updateSettings.mock.calls[0][0] as FormData).get('tableCount')).toBe('30');

    updateSettings.mockClear();
    const resto = renderHook(() =>
      useSettingsData({ ...tenant, establishment_type: 'restaurant' } as SettingsTenant),
    );
    await act(async () => {
      await resto.result.current.onSubmit(resto.result.current.form.getValues());
    });
    expect((updateSettings.mock.calls[0][0] as FormData).has('tableCount')).toBe(false);
  });

  // Audit securite du 2026-12-13 (L4-B4): le serveur n'accepte plus qu'un logo
  // de notre stockage. Un logo enregistre avant, pas modifie, ne doit pas
  // bloquer l'enregistrement des autres reglages: il n'est pas renvoye.
  it('does not resend an untouched logo, but sends a changed or removed one', async () => {
    updateSettings.mockResolvedValue({ success: true });
    const ancien = { ...tenant, logo_url: 'https://ancien.example/logo.png' } as SettingsTenant;
    const { result } = renderHook(() => useSettingsData(ancien));

    act(() => {
      result.current.form.setValue('name', 'Resto Ouaga', { shouldDirty: true });
    });
    await act(async () => {
      await result.current.onSubmit(result.current.form.getValues());
    });
    expect((updateSettings.mock.calls[0][0] as FormData).has('logoUrl')).toBe(false);

    act(() => result.current.handleLogoRemove());
    await act(async () => {
      await result.current.onSubmit(result.current.form.getValues());
    });
    expect((updateSettings.mock.calls[1][0] as FormData).get('logoUrl')).toBe('');
  });

  it('sends a recognised country, changed or not; an unknown name must not block the rest', async () => {
    updateSettings.mockResolvedValue({ success: true });
    const { result } = renderHook(() => useSettingsData({ ...tenant, country: 'Burkina Fasso' }));
    const save = () => act(() => result.current.onSubmit(result.current.form.getValues()));
    const sent = (call: number) => updateSettings.mock.calls[call][0] as FormData;

    await save();
    expect(sent(0).has('country')).toBe(false);

    act(() => result.current.form.setValue('country', 'Burkina Faso', { shouldDirty: true }));
    await save();
    expect(sent(1).get('country')).toBe('Burkina Faso');

    await save();
    expect(sent(2).get('country')).toBe('Burkina Faso');
  });
});
