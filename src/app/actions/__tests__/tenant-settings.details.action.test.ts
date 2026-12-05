/**
 * Parametres > details propres au type (etoiles, terrasse, wifi...).
 * Verrouille: absents = intouches; invalides = refuses (pas ignores en silence);
 * filtres par type au moment d'enregistrer.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Coupure du restaurant (A-02): la garde est simulee ici, sa logique est testee
// dans lib/billing/__tests__/assert-tenant-serving.test.ts.
const { mockAssertServing } = vi.hoisted(() => ({ mockAssertServing: vi.fn() }));
vi.mock('@/lib/billing/assert-tenant-serving', async () => {
  const { AuthError } = await import('@/lib/auth/get-session');
  class TenantLockedError extends AuthError {
    constructor(message = 'Ce restaurant est temporairement indisponible') {
      super(message, 403);
    }
  }
  return { assertTenantServing: mockAssertServing, TenantLockedError };
});

const updateSettings = vi.fn();
// Droits de l'appelant et reglages actuels du restaurant, pilotes par test.
const session = vi.hoisted(() => ({
  levels: { 'settings.edit': 'full', 'reports.money': 'full' } as Record<string, string>,
  current: { timezone: 'Africa/Douala', service_day_start_hour: 6 } as Record<
    string,
    unknown
  > | null,
}));

vi.mock('@/services/storage-cleanup.service', () => ({
  getStorageCleanup: () => ({
    imageUrlsOf: async () => [],
    logoUrlOf: async () => [],
    release: async () => undefined,
    releaseUnreferencedFiles: async () => undefined,
    purgeTenant: async () => undefined,
  }),
}));
vi.mock('next/cache', () => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (k: string) => k }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/services/audit.service', () => ({ createAuditService: () => ({ log: vi.fn() }) }));
// Le journal s'ecrit par le client service_role (C1); le service d'audit est simule.
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn(() => ({})) }));
vi.mock('@/services/tenant.service', () => ({ createTenantService: () => ({ updateSettings }) }));
vi.mock('@/lib/auth/get-session', () => ({
  AuthError: class AuthError extends Error {},
  getAuthenticatedUserWithTenant: async () => ({
    tenantId: 't1',
    postes: ['owner'],
    user: { id: 'u1', email: 'o@x.test' },
    levels: session.levels,
    supabase: {
      from: () => ({
        select: () => ({
          eq: () => ({
            single: async () => ({ data: { slug: 'resto' } }),
            maybeSingle: async () => ({ data: session.current }),
          }),
        }),
      }),
    },
  }),
}));

import { actionUpdateTenantSettings } from '../tenant-settings';
import { ServiceError } from '@/services/errors';
import { logger } from '@/lib/logger';

function form(entries: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.append(k, v);
  return f;
}

beforeEach(() => {
  vi.clearAllMocks();
  updateSettings.mockResolvedValue(undefined);
  session.levels = { 'settings.edit': 'full', 'reports.money': 'full' };
  session.current = { timezone: 'Africa/Douala', service_day_start_hour: 6 };
});

describe('actionUpdateTenantSettings - establishmentDetails', () => {
  it('enregistre les details du type choisi, et seulement eux', async () => {
    const r = await actionUpdateTenantSettings(
      form({
        establishmentType: 'hotel',
        establishmentDetails: JSON.stringify({ starRating: 5, hasTerrace: true }),
      }),
    );
    expect(r).toEqual({ success: true });
    expect(updateSettings).toHaveBeenCalledWith(
      't1',
      expect.objectContaining({ establishmentDetails: { starRating: 5 } }),
    );
  });

  it('ne touche PAS aux details quand le champ est absent (sauvegarde partielle)', async () => {
    await actionUpdateTenantSettings(form({ customDomain: 'menu.resto.test' }));
    const settings = updateSettings.mock.calls[0][1] as Record<string, unknown>;
    expect(settings.establishmentDetails).toBeUndefined();
  });

  it('refuse un JSON illisible au lieu de l ignorer', async () => {
    const r = await actionUpdateTenantSettings(
      form({ establishmentType: 'hotel', establishmentDetails: '{pas du json' }),
    );
    expect(r.success).toBe(false);
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it('refuse des details hors bornes', async () => {
    const r = await actionUpdateTenantSettings(
      form({ establishmentType: 'hotel', establishmentDetails: JSON.stringify({ starRating: 9 }) }),
    );
    expect(r.success).toBe(false);
    expect(updateSettings).not.toHaveBeenCalled();
  });
});

describe('actionUpdateTenantSettings - refus de la base (B103)', () => {
  it('dit clairement que le droit manque, sans journaliser une erreur', async () => {
    updateSettings.mockRejectedValue(
      new ServiceError('Votre role ne permet pas de modifier les parametres', 'UNAUTHORIZED'),
    );
    const r = await actionUpdateTenantSettings(form({ name: 'Resto' }));
    expect(r).toEqual({ success: false, error: 'settingsForbidden' });
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('temoin: une vraie panne garde le message generique et le journal d erreur', async () => {
    updateSettings.mockRejectedValue(new ServiceError('boom', 'INTERNAL'));
    const r = await actionUpdateTenantSettings(form({ name: 'Resto' }));
    expect(r).toEqual({ success: false, error: 'settingsUpdateError' });
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});

describe('actionUpdateTenantSettings - journee de service (lot 2)', () => {
  it('un champ vide est REFUSE, pas lu comme minuit', async () => {
    const r = await actionUpdateTenantSettings(form({ name: 'Resto', serviceDayStartHour: '' }));
    expect(r.success).toBe(false);
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it('temoin : "0" est une vraie valeur (minuit) et s enregistre', async () => {
    const r = await actionUpdateTenantSettings(form({ name: 'Resto', serviceDayStartHour: '0' }));
    expect(r).toEqual({ success: true });
    expect(updateSettings).toHaveBeenCalledWith(
      't1',
      expect.objectContaining({ serviceDayStartHour: 0 }),
    );
  });

  describe('sans reports.money (settings.edit seul)', () => {
    beforeEach(() => {
      session.levels = { 'settings.edit': 'full' };
    });

    it('changer l heure de la journee de service est refuse, rien n est ecrit', async () => {
      const r = await actionUpdateTenantSettings(form({ name: 'Resto', serviceDayStartHour: '3' }));
      expect(r).toEqual({ success: false, error: 'serviceDayForbidden' });
      expect(updateSettings).not.toHaveBeenCalled();
    });

    it('changer de pays (donc de fuseau) est refuse', async () => {
      const r = await actionUpdateTenantSettings(form({ name: 'Resto', country: 'Burkina Faso' }));
      expect(r).toEqual({ success: false, error: 'serviceDayForbidden' });
      expect(updateSettings).not.toHaveBeenCalled();
    });

    it('temoin : la meme heure et un pays du meme fuseau s enregistrent (le formulaire les renvoie toujours)', async () => {
      const r = await actionUpdateTenantSettings(
        form({ name: 'Resto', serviceDayStartHour: '6', country: 'Cameroun' }),
      );
      expect(r).toEqual({ success: true });
      expect(updateSettings).toHaveBeenCalled();
    });

    it('reglages actuels illisibles : refus (jamais d ecriture a l aveugle)', async () => {
      session.current = null;
      const r = await actionUpdateTenantSettings(form({ name: 'Resto', serviceDayStartHour: '6' }));
      expect(r).toEqual({ success: false, error: 'serviceDayForbidden' });
      expect(updateSettings).not.toHaveBeenCalled();
    });
  });

  it('temoin : avec reports.money, l heure et le pays changent', async () => {
    const r = await actionUpdateTenantSettings(
      form({ name: 'Resto', serviceDayStartHour: '3', country: 'Burkina Faso' }),
    );
    expect(r).toEqual({ success: true });
    expect(updateSettings).toHaveBeenCalledWith(
      't1',
      expect.objectContaining({ serviceDayStartHour: 3, country: 'Burkina Faso' }),
    );
  });
});

describe('actionUpdateTenantSettings - teamSize (lot 4 B)', () => {
  it('teamSize valide: transmis au service', async () => {
    const r = await actionUpdateTenantSettings(form({ teamSize: '3-7' }));
    expect(r).toEqual({ success: true });
    expect(updateSettings).toHaveBeenCalledWith('t1', expect.objectContaining({ teamSize: '3-7' }));
  });

  it('teamSize hors liste: refuse, service non appele', async () => {
    const r = await actionUpdateTenantSettings(form({ teamSize: '10' }));
    expect(r.success).toBe(false);
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it('champ absent: teamSize non transmis (sauvegarde partielle)', async () => {
    await actionUpdateTenantSettings(form({ customDomain: 'menu.resto.test' }));
    const settings = updateSettings.mock.calls[0][1] as Record<string, unknown>;
    expect(settings.teamSize).toBeUndefined();
  });
});
