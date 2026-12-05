import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createTenantService } from '../tenant.service';

function mockSupabase(count: number | null = 1) {
  const eq = vi.fn().mockResolvedValue({ error: null, count });
  const update = vi.fn().mockReturnValue({ eq });
  const from = vi.fn().mockReturnValue({ update });
  return { client: { from } as unknown as SupabaseClient, update, eq, from };
}

const base = {
  name: 'Resto',
  primaryColor: '#000000',
  secondaryColor: '#FFFFFF',
} as const;

describe('tenant.service updateSettings (partial PATCH)', () => {
  it('writes only the provided fields on a partial save (no clobber)', async () => {
    const { client, update, eq } = mockSupabase();

    await createTenantService(client).updateSettings('tenant-1', {
      ...base,
      openingHours: {},
    });

    const payload = update.mock.calls[0]![0] as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual(
      ['name', 'opening_hours', 'primary_color', 'secondary_color', 'updated_at'].sort(),
    );
    // The bug: these unrelated columns must NOT be written on a partial save.
    expect(payload).not.toHaveProperty('currency');
    expect(payload).not.toHaveProperty('tax_rate');
    expect(payload).not.toHaveProperty('enable_tax');
    expect(payload).not.toHaveProperty('supported_currencies');
    expect(payload.opening_hours).toEqual({});
    expect(eq).toHaveBeenCalledWith('id', 'tenant-1');
  });

  it('writes every provided field on a full save', async () => {
    const { client, update } = mockSupabase();

    await createTenantService(client).updateSettings('tenant-1', {
      ...base,
      currency: 'EUR',
      enableTax: true,
      taxRate: 20,
      enableCoupons: true,
      idleTimeoutMinutes: null,
    });

    const payload = update.mock.calls[0]![0] as Record<string, unknown>;
    expect(payload.currency).toBe('EUR');
    expect(payload.enable_tax).toBe(true);
    expect(payload.tax_rate).toBe(20);
    expect(payload.enable_coupons).toBe(true);
    // null is a real value (timeout disabled) and must be written
    expect(payload).toHaveProperty('idle_timeout_minutes', null);
  });

  it('never writes custom_domain: only the platform sets a domain (C-083)', async () => {
    const { client, update } = mockSupabase();

    await createTenantService(client).updateSettings('tenant-1', {
      ...base,
      // An old client still sending the field must not reach the column.
      ...({ customDomain: 'shop.example.com' } as Record<string, unknown>),
    });

    const payload = update.mock.calls[0]![0] as Record<string, unknown>;
    expect(payload).not.toHaveProperty('custom_domain');
  });

  it('skips idle_timeout_minutes entirely when it is undefined', async () => {
    const { client, update } = mockSupabase();

    await createTenantService(client).updateSettings('tenant-1', { ...base });

    const payload = update.mock.calls[0]![0] as Record<string, unknown>;
    expect(payload).not.toHaveProperty('idle_timeout_minutes');
  });

  it('asks for an exact row count on the update', async () => {
    const { client, update } = mockSupabase();

    await createTenantService(client).updateSettings('tenant-1', { ...base });

    expect(update.mock.calls[0]![1]).toEqual({ count: 'exact' });
  });

  it('fails honestly when the update matched no row (refused by RLS, B103)', async () => {
    const { client } = mockSupabase(0);

    await expect(
      createTenantService(client).updateSettings('tenant-1', { ...base, taxRate: 0 }),
    ).rejects.toMatchObject({ name: 'ServiceError', code: 'UNAUTHORIZED' });
  });

  it('rejects an invalid hex color before any write', async () => {
    const { client, update } = mockSupabase();

    await expect(
      createTenantService(client).updateSettings('tenant-1', { ...base, primaryColor: 'red' }),
    ).rejects.toThrow();
    expect(update).not.toHaveBeenCalled();
  });
});

describe('tenant.service updateSettings: fuseau et journee de service (lot 2)', () => {
  it('ecrit country ET timezone dans le meme update', async () => {
    const { client, update } = mockSupabase();

    await createTenantService(client).updateSettings('tenant-1', {
      ...base,
      country: 'Burkina Faso',
    });

    expect(update).toHaveBeenCalledTimes(1);
    const payload = update.mock.calls[0]![0] as Record<string, unknown>;
    expect(payload.country).toBe('Burkina Faso');
    expect(payload.timezone).toBe('Africa/Ouagadougou');
  });

  it('sans country dans la saisie, timezone n est PAS ecrit (temoin)', async () => {
    const { client, update } = mockSupabase();

    await createTenantService(client).updateSettings('tenant-1', { ...base });

    const payload = update.mock.calls[0]![0] as Record<string, unknown>;
    expect(payload).not.toHaveProperty('country');
    expect(payload).not.toHaveProperty('timezone');
  });

  it('ecrit serviceDayStartHour en service_day_start_hour, 0 compris', async () => {
    const { client, update } = mockSupabase();

    await createTenantService(client).updateSettings('tenant-1', {
      ...base,
      serviceDayStartHour: 5,
    });
    await createTenantService(client).updateSettings('tenant-1', {
      ...base,
      serviceDayStartHour: 0,
    });

    expect((update.mock.calls[0]![0] as Record<string, unknown>).service_day_start_hour).toBe(5);
    expect(update.mock.calls[1]![0]).toHaveProperty('service_day_start_hour', 0);
  });

  it('serviceDayStartHour absent: la colonne n est pas ecrite (temoin)', async () => {
    const { client, update } = mockSupabase();

    await createTenantService(client).updateSettings('tenant-1', { ...base });

    expect(update.mock.calls[0]![0]).not.toHaveProperty('service_day_start_hour');
  });

  it('un refus de droit de la base (42501, garde de la journee de service) devient UNAUTHORIZED, pas une panne', async () => {
    const eq = vi.fn().mockResolvedValue({ error: { code: '42501', message: 'x' }, count: null });
    const client = {
      from: vi.fn().mockReturnValue({ update: vi.fn().mockReturnValue({ eq }) }),
    } as unknown as SupabaseClient;
    await expect(
      createTenantService(client).updateSettings('tenant-1', { ...base, serviceDayStartHour: 3 }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('temoin : une autre erreur de la base reste INTERNAL', async () => {
    const eq = vi.fn().mockResolvedValue({ error: { code: '23514', message: 'x' }, count: null });
    const client = {
      from: vi.fn().mockReturnValue({ update: vi.fn().mockReturnValue({ eq }) }),
    } as unknown as SupabaseClient;
    await expect(
      createTenantService(client).updateSettings('tenant-1', { ...base, serviceDayStartHour: 3 }),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
  });
});

describe('tenant.service updateSettings - taille de l equipe (lot 4 B)', () => {
  it('teamSize devient taille_equipe', async () => {
    const { client, update } = mockSupabase();
    await createTenantService(client).updateSettings('tenant-1', { ...base, teamSize: '3-7' });
    const payload = update.mock.calls[0]![0] as Record<string, unknown>;
    expect(payload.taille_equipe).toBe('3-7');
  });

  it('temoin negatif: absent, la cle est absente', async () => {
    const { client, update } = mockSupabase();
    await createTenantService(client).updateSettings('tenant-1', { ...base });
    const payload = update.mock.calls[0]![0] as Record<string, unknown>;
    expect(payload).not.toHaveProperty('taille_equipe');
  });
});
