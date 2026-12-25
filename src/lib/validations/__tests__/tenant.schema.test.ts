import { describe, it, expect } from 'vitest';
import { updateTenantSettingsSchema } from '../tenant.schema';

import { COUNTRY_TZ, normalizeCountry } from '@/lib/timezones';
import { SETTINGS_COUNTRIES } from '../platform-client.schema';

describe('updateTenantSettingsSchema', () => {
  it('enregistre encore un type historique (boutique, pharmacie, salon, commerce)', () => {
    for (const establishmentType of ['retail', 'boutique', 'pharmacy', 'salon']) {
      const result = updateTenantSettingsSchema.safeParse({ name: 'Chez Awa', establishmentType });
      expect(result.success && result.data.establishmentType).toBe(establishmentType);
    }
  });

  const validInput = {
    name: 'Mon Restaurant',
    primaryColor: '#CCFF00',
    secondaryColor: '#000000',
  };

  it('should accept valid settings', () => {
    const result = updateTenantSettingsSchema.safeParse(validInput);
    expect(result.success).toBe(true);
  });

  it('should reject short name', () => {
    const result = updateTenantSettingsSchema.safeParse({ ...validInput, name: 'A' });
    expect(result.success).toBe(false);
  });

  it('should reject name exceeding 100 characters', () => {
    const result = updateTenantSettingsSchema.safeParse({ ...validInput, name: 'a'.repeat(101) });
    expect(result.success).toBe(false);
  });

  it('should accept 3-digit hex colors', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      primaryColor: '#FFF',
      secondaryColor: '#000',
    });
    expect(result.success).toBe(true);
  });

  // B27: la vitrine ne lit que #RRGGBB; un #RGB enregistre tel quel affichait
  // le lime ATTABL a la place de la couleur du restaurant.
  it('B27: stores a 3-digit hex color as #RRGGBB', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      primaryColor: '#f80',
      secondaryColor: '#000',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.primaryColor).toBe('#FF8800');
      expect(result.data.secondaryColor).toBe('#000000');
    }
  });

  it('should accept 6-digit hex colors', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      primaryColor: '#FF00FF',
      secondaryColor: '#123ABC',
    });
    expect(result.success).toBe(true);
  });

  it('should reject invalid hex color format', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      primaryColor: 'red',
    });
    expect(result.success).toBe(false);
  });

  it('should reject hex color without #', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      primaryColor: 'CCFF00',
    });
    expect(result.success).toBe(false);
  });

  it('should accept optional description', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      description: 'Un excellent restaurant',
    });
    expect(result.success).toBe(true);
  });

  it('should reject description exceeding 500 characters', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      description: 'a'.repeat(501),
    });
    expect(result.success).toBe(false);
  });

  it('should accept optional address and phone', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      address: '123 Rue du Test',
      phone: '+33612345678',
    });
    expect(result.success).toBe(true);
  });

  it('should accept empty logoUrl', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      logoUrl: '',
    });
    expect(result.success).toBe(true);
  });

  it('should accept a logo from our own storage', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      logoUrl: 'https://projet.supabase.co/storage/v1/object/public/logos/t1/logo.png',
    });
    expect(result.success).toBe(true);
  });

  // Audit securite du 2026-12-13 (L4-B4): une adresse tierce ferait charger
  // l'image chez un tiers par chaque invite et chaque convive.
  it('should reject a logo hosted on a third-party site', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      logoUrl: 'https://example.com/logo.png',
    });
    expect(result.success).toBe(false);
  });

  it('should reject a protocol-relative logo address', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      logoUrl: '//example.com/logo.png',
    });
    expect(result.success).toBe(false);
  });

  it('should reject invalid URL for logoUrl', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      logoUrl: 'not-a-url',
    });
    expect(result.success).toBe(false);
  });

  // --- Idle timeout tests -------------------------------

  it('should accept valid idle timeout minutes', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      idleTimeoutMinutes: 30,
    });
    expect(result.success).toBe(true);
  });

  it('should reject idle timeout below 5 minutes', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      idleTimeoutMinutes: 2,
    });
    expect(result.success).toBe(false);
  });

  it('should reject idle timeout above 120 minutes', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      idleTimeoutMinutes: 200,
    });
    expect(result.success).toBe(false);
  });

  it('should accept valid screen lock mode', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      screenLockMode: 'password',
    });
    expect(result.success).toBe(true);
  });

  it('should reject invalid screen lock mode', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      screenLockMode: 'biometric',
    });
    expect(result.success).toBe(false);
  });

  it('should accept null idle timeout (disabled)', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      idleTimeoutMinutes: null,
    });
    expect(result.success).toBe(true);
  });

  // --- Opening hours ---------------------------------------
  it('should accept a valid opening-hours map', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      openingHours: {
        mon: { open: '09:00', close: '22:00' },
        sat: { open: '10:00', close: '23:30' },
      },
    });
    expect(result.success).toBe(true);
  });

  it('should accept an empty opening-hours map (always open)', () => {
    const result = updateTenantSettingsSchema.safeParse({ ...validInput, openingHours: {} });
    expect(result.success).toBe(true);
  });

  it('should reject a malformed time (not HH:mm / out of range)', () => {
    expect(
      updateTenantSettingsSchema.safeParse({
        ...validInput,
        openingHours: { mon: { open: '9:00', close: '22:00' } },
      }).success,
    ).toBe(false);
    expect(
      updateTenantSettingsSchema.safeParse({
        ...validInput,
        openingHours: { mon: { open: '08:00', close: '25:00' } },
      }).success,
    ).toBe(false);
  });

  it('should reject when close is not after open', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      openingHours: { mon: { open: '22:00', close: '09:00' } },
    });
    expect(result.success).toBe(false);
  });

  it('should reject an unknown weekday key', () => {
    const result = updateTenantSettingsSchema.safeParse({
      ...validInput,
      openingHours: { funday: { open: '09:00', close: '22:00' } },
    });
    expect(result.success).toBe(false);
  });
});

describe('updateTenantSettingsSchema: serviceDayStartHour', () => {
  const valide = { name: 'Mon Restaurant', primaryColor: '#CCFF00', secondaryColor: '#000000' };
  const essai = (serviceDayStartHour: number) =>
    updateTenantSettingsSchema.safeParse({ ...valide, serviceDayStartHour }).success;

  it('accepte 0 et 23, les deux bornes (et une valeur du milieu)', () => {
    expect(essai(0)).toBe(true);
    expect(essai(5)).toBe(true);
    expect(essai(23)).toBe(true);
  });

  it('refuse 24, -1 et 6.5', () => {
    expect(essai(24)).toBe(false);
    expect(essai(-1)).toBe(false);
    expect(essai(6.5)).toBe(false);
  });

  it('le champ reste optionnel', () => {
    expect(updateTenantSettingsSchema.safeParse(valide).success).toBe(true);
  });
});

describe('updateTenantSettingsSchema - teamSize (lot 4 B)', () => {
  const validInput = { name: 'Mon Restaurant', primaryColor: '#CCFF00', secondaryColor: '#000000' };

  it('teamSize 8+ accepte', () => {
    expect(updateTenantSettingsSchema.safeParse({ ...validInput, teamSize: '8+' }).success).toBe(
      true,
    );
  });

  it('temoin negatif: 10 refuse', () => {
    expect(updateTenantSettingsSchema.safeParse({ ...validInput, teamSize: '10' }).success).toBe(
      false,
    );
  });

  it('non-regression: un type historique reste accepte', () => {
    expect(
      updateTenantSettingsSchema.safeParse({ ...validInput, establishmentType: 'retail' }).success,
    ).toBe(true);
  });
});

describe('updateTenantSettingsSchema - country', () => {
  const country = (value: string) =>
    updateTenantSettingsSchema.safeParse({ name: 'Resto', country: value });

  it.each(['République du Niger', 'Burkina Fasso', 'Congo', 'Atlantide'])(
    'refuses "%s": the times and payment methods would be wrong',
    (value) => {
      expect(country(value).error?.issues[0].message).toContain('choisissez-le dans la liste');
    },
  );

  it.each([
    ['Niger', 'Niger'],
    ["cote d'ivoire", "Côte d'Ivoire"],
    ['CM', 'Cameroun'],
    ['France', 'France'],
  ])('writes "%s" as listed', (value, listed) => {
    expect(country(value).data?.country).toBe(listed);
  });

  it('an empty country leaves the stored one untouched', () => {
    expect(country('').data?.country).toBeUndefined();
  });

  it('lists every country whose timezone is known, once', () => {
    expect(SETTINGS_COUNTRIES.map(normalizeCountry).sort()).toEqual(Object.keys(COUNTRY_TZ).sort());
  });
});
