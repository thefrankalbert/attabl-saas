// @vitest-environment happy-dom
import { StrictMode } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

// B102: l'enregistrement automatique relisait admin_users par user_id avec
// maybeSingle(): un compte rattache a deux restaurants restait bloque sur
// "enregistrement en cours". Le restaurant est celui de la page, et l'etat doit
// revenir a idle dans tous les cas.

const saveConfig = vi.fn();
const getUser = vi.fn();
const { toast, logError } = vi.hoisted(() => ({ toast: vi.fn(), logError: vi.fn() }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('@/lib/logger', () => ({ logger: { error: logError, warn: vi.fn(), info: vi.fn() } }));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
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
  ChevaletControls: ({ onChange }: { onChange: (p: { verso: 'logo' }) => void }) => (
    <button type="button" onClick={() => onChange({ verso: 'logo' })}>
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

async function modifierEtAttendreSauvegarde() {
  render(<ChevaletEditor tenant={tenant} savedConfig={null} />);
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole('button', { name: 'modifier' }));
  await vi.advanceTimersByTimeAsync(2100);
}

describe('ChevaletEditor: enregistrement automatique', () => {
  it('n ecrit rien a la simple ouverture, meme en StrictMode', async () => {
    vi.useFakeTimers();
    render(
      <StrictMode>
        <ChevaletEditor tenant={tenant} savedConfig={null} />
      </StrictMode>,
    );
    await vi.advanceTimersByTimeAsync(2100);
    expect(saveConfig).not.toHaveBeenCalled();
  });

  it('enregistre pour le restaurant de la page, sans relire admin_users', async () => {
    saveConfig.mockResolvedValue(undefined);
    await modifierEtAttendreSauvegarde();
    expect(saveConfig).toHaveBeenCalledWith('tenant-page', expect.any(Object));
    expect(screen.queryByText('saving')).toBeNull();
    await vi.advanceTimersByTimeAsync(2100);
    expect(screen.queryByText('saved')).toBeNull();
  });

  it('une erreur d enregistrement ramene l etat a idle (pas de "saving" bloque)', async () => {
    saveConfig.mockRejectedValue(new Error('boom'));
    await modifierEtAttendreSauvegarde();
    expect(saveConfig).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('saving')).toBeNull();
    expect(screen.queryByText('saved')).toBeNull();
    expect(toast).toHaveBeenCalledWith({ title: 'saveError', variant: 'destructive' });
    expect(logError).toHaveBeenCalledTimes(1);
  });

  it('temoin: un enregistrement reussi n affiche pas d erreur', async () => {
    saveConfig.mockResolvedValue(undefined);
    await modifierEtAttendreSauvegarde();
    expect(toast).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });
});
