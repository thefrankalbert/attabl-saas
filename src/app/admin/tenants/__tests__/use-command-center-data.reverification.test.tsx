// @vitest-environment happy-dom
import React, { useEffect } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Tenant } from '@/types/command-center.types';

// PR B2: preuve de plateforme trop ancienne sur le Command Center. UNE boite pour
// les deux chargements ; apres une annulation, plus de boite toutes les 60 s, plus
// de requetes parasites et plus de journal d'erreur ; l'utilisateur relance a la main.

const { t } = vi.hoisted(() => ({ t: (key: string) => key }));
vi.mock('next-intl', () => ({ useTranslations: () => t }));
const { logger } = vi.hoisted(() => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
vi.mock('@/lib/logger', () => ({ logger }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ from: vi.fn() }) }));
vi.mock('@/app/actions/mfa', () => ({ actionVerifyMfaCode: vi.fn() }));

import { useCommandCenterData, type CommandCenterData } from '../use-command-center-data';

const TENANT: Tenant = {
  id: '22222222-2222-4222-a222-222222222222',
  slug: 'resto',
  name: 'Resto',
  subscription_status: 'active',
  subscription_plan: 'pro',
  is_active: true,
};
const BASE_TENANTS = [TENANT];
const LOGOS = new Map<string, string | null>();

let latest: CommandCenterData;

function Host() {
  const data = useCommandCenterData(
    { baseTenants: BASE_TENANTS, logoBySlug: LOGOS, superAdmin: true },
    'day',
  );
  useEffect(() => {
    latest = data;
  });
  return data.reverificationDialog;
}

const refus403 = { ok: false, status: 403, json: async () => ({ code: 'reverification_requise' }) };

describe('useCommandCenterData: reverification requise', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    fetchMock = vi.fn(async () => refus403);
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('une seule boite pour les deux chargements ; annulation: silence, puis relance a la main', async () => {
    render(<Host />);
    await screen.findByRole('dialog');
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2); // vue d'ensemble + graphique

    // Rafraichissement automatique pendant que la boite est ouverte: rien de plus.
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await userEvent
      .setup({ advanceTimers: vi.advanceTimersByTime })
      .click(screen.getByRole('button', { name: 'cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(latest.error).toBe(true));
    expect(logger.error).not.toHaveBeenCalled();

    // Apres annulation: ni requete ni boite aux tours suivants.
    await act(async () => {
      vi.advanceTimersByTime(180_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(logger.error).not.toHaveBeenCalled();

    // Relance voulue par l'utilisateur: la boite peut revenir.
    await act(async () => {
      void latest.refresh();
    });
    await screen.findByRole('dialog');
    expect(fetchMock.mock.calls.length).toBeGreaterThan(2);
  });
});
