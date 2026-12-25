// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, screen, fireEvent, cleanup } from '@testing-library/react';

// B102: l'enregistrement automatique relisait admin_users par user_id avec
// maybeSingle(): un compte rattache a deux restaurants restait bloque sur
// "enregistrement en cours". Le restaurant est celui de la page, et l'etat doit
// revenir a idle dans tous les cas.

const saveConfig = vi.fn();
const getUser = vi.fn();
const { toast, logError } = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn() },
  logError: vi.fn(),
}));
// Le vrai useToast : sa fonction doit rester la meme d'un affichage a l'autre.
vi.mock('sonner', () => ({ toast }));
vi.mock('@/lib/logger', () => ({ logger: { error: logError, warn: vi.fn(), info: vi.fn() } }));
vi.mock('next-intl', () => {
  const t = (k: string) => k;
  return { useTranslations: () => t };
});
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: { getUser },
    from: () => {
      throw new Error('admin_users ne doit plus etre relu');
    },
  }),
}));
vi.mock('@/services/supports.service', () => ({
  createSupportsService: () => ({ saveConfig }),
}));
vi.mock('../ChevaletControls', () => ({
  ChevaletControls: ({ onChange }: { onChange: (p: { verso: 'none' }) => void }) => (
    <button type="button" onClick={() => onChange({ verso: 'none' })}>
      modifier
    </button>
  ),
}));
vi.mock('../ChevaletPreview', () => ({ ChevaletPreview: () => null }));

import { ChevaletEditor } from '../ChevaletEditor';

const tenant = {
  id: 'tenant-page',
  slug: 'resto',
  name: 'Chez Awa',
  description: null,
  logoUrl: null,
  primaryColor: '#FF8800',
  secondaryColor: '#FFFFFF',
  menuUrl: 'https://resto.attabl.com',
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

const attendre = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

async function modifierEtAttendreSauvegarde() {
  render(<ChevaletEditor tenant={tenant} savedConfig={null} />);
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole('button', { name: 'modifier' }));
  await attendre(2100);
}

describe('ChevaletEditor: enregistrement automatique', () => {
  it('enregistre pour le restaurant de la page, sans relire admin_users', async () => {
    saveConfig.mockResolvedValue(undefined);
    await modifierEtAttendreSauvegarde();
    expect(saveConfig).toHaveBeenCalledWith('tenant-page', expect.any(Object));
    expect(screen.queryByText('saving')).toBeNull();
    await attendre(2100);
    expect(screen.queryByText('saved')).toBeNull();
  });

  it('une erreur d enregistrement ramene l etat a idle (pas de "saving" bloque)', async () => {
    saveConfig.mockRejectedValue(new Error('boom'));
    await modifierEtAttendreSauvegarde();
    expect(saveConfig).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('saving')).toBeNull();
    expect(screen.queryByText('saved')).toBeNull();
    expect(toast.error).toHaveBeenCalledWith('saveError', { description: undefined });
    expect(logError).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['reussi', () => saveConfig.mockResolvedValue(undefined)],
    ['refuse', () => saveConfig.mockRejectedValue(new Error('boom'))],
  ])('un changement, un seul enregistrement en une minute (%s)', async (_, repondre) => {
    repondre();
    await modifierEtAttendreSauvegarde();
    await attendre(60_000);
    expect(saveConfig).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'modifier' }));
    await attendre(60_000);
    expect(saveConfig).toHaveBeenCalledTimes(2);
  });

  it('temoin: un enregistrement reussi n affiche pas d erreur', async () => {
    saveConfig.mockResolvedValue(undefined);
    await modifierEtAttendreSauvegarde();
    expect(toast.error).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });
});
