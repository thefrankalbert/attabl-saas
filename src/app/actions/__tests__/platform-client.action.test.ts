import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthError } from '@/lib/auth/get-session';
import { ServiceError } from '@/services/errors';

// Creation d'un client par la console: geste sensible (code de moins de 15 min),
// limite par operateur, et RIEN n'est cree quand la garde ou la limite refuse.

const { requireSuperAdmin, clientService, createCheck, resendCheck, envoi, liberer } = vi.hoisted(
  () => ({
    requireSuperAdmin: vi.fn(),
    clientService: { createClient: vi.fn(), resendActivation: vi.fn() },
    createCheck: vi.fn(),
    resendCheck: vi.fn(),
    envoi: vi.fn(),
    liberer: vi.fn(),
  }),
);
vi.mock('@/lib/auth/require-super-admin', () => ({ requireSuperAdmin }));
vi.mock('@/services/platform-client.service', () => ({
  createPlatformClientService: () => clientService,
}));
vi.mock('@/services/platform-admin.service', () => ({ createPlatformAdminService: () => ({}) }));
vi.mock('@/services/platform-settings.service', () => ({ saveSupportContact: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({
  restaurantCreateLimiter: { check: createCheck },
  adminPasswordResetLinkLimiter: { check: resendCheck },
  envoiAutorisePourCompte: envoi,
  libererEnvoi: liberer,
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));

import { actionCreateClient, actionResendActivation } from '../platform-admin';

const ID = '3f2b8c1e-5d4a-4b6e-9c7d-1a2b3c4d5e6f';
const INPUT = {
  restaurantName: 'Le Jardin',
  ownerName: 'Awa Traore',
  email: 'Awa@Jardin.test',
  phone: '',
  country: 'Burkina Faso',
  city: 'Ouagadougou',
  currency: 'XOF',
  plan: 'starter',
};

beforeEach(() => {
  vi.clearAllMocks();
  requireSuperAdmin.mockResolvedValue({ user: { id: 'super-1', email: 'ops@attabl.com' } });
  createCheck.mockResolvedValue({ success: true });
  resendCheck.mockResolvedValue({ success: true });
  envoi.mockResolvedValue(true);
  clientService.createClient.mockResolvedValue({
    tenantId: ID,
    slug: 'le-jardin',
    frozen: false,
    emailDelivered: true,
    activationUrl: 'https://attabl.com/auth/activation#t=abc.def',
    prefillSaved: false,
  });
  clientService.resendActivation.mockResolvedValue({
    mode: 'activation',
    emailDelivered: true,
    activationUrl: 'https://attabl.com/auth/activation#t=new.sig',
  });
});

describe('actionCreateClient', () => {
  it('code de moins de 15 min, limite par operateur, adresse normalisee', async () => {
    const res = await actionCreateClient(INPUT);
    expect(requireSuperAdmin).toHaveBeenCalledWith({ recentWithinSeconds: 15 * 60 });
    expect(createCheck).toHaveBeenCalledWith('plateforme-client:super-1');
    expect(clientService.createClient).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'awa@jardin.test', plan: 'starter' }),
      { userId: 'super-1', email: 'ops@attabl.com' },
    );
    // L'echec du pre-remplissage remonte jusqu'au super admin.
    expect(res).toMatchObject({
      success: true,
      emailDelivered: true,
      frozen: false,
      prefillSaved: false,
    });
  });

  it.each([
    ['non connecte (401)', new AuthError('Non authentifie', 401)],
    ['pas super administrateur (403)', new AuthError('Acces refuse', 403)],
    ['session aal1 (403)', new AuthError('Double authentification requise', 403)],
    ['code trop ancien', new AuthError('Reverification requise', 403, 'reverification_requise')],
  ])('%s: refus, rien n est cree ni compte', async (_cas, err) => {
    requireSuperAdmin.mockRejectedValue(err);
    const res = await actionCreateClient(INPUT);
    expect(res).toHaveProperty('error');
    expect(createCheck).not.toHaveBeenCalled();
    expect(clientService.createClient).not.toHaveBeenCalled();
  });

  it('limite atteinte: refus, aucun appel Auth', async () => {
    createCheck.mockResolvedValue({ success: false });
    const res = await actionCreateClient(INPUT);
    expect(res.error).toBeTruthy();
    expect(clientService.createClient).not.toHaveBeenCalled();
  });

  it('saisie invalide: refus avant le service', async () => {
    const res = await actionCreateClient({ ...INPUT, email: 'pas-une-adresse' });
    expect(res.error).toBeTruthy();
    expect(clientService.createClient).not.toHaveBeenCalled();
  });

  it('adresse deja inscrite: message clair', async () => {
    clientService.createClient.mockRejectedValue(
      new ServiceError('EMAIL_ALREADY_REGISTERED', 'CONFLICT'),
    );
    const res = await actionCreateClient(INPUT);
    expect(res.error).toContain('déjà un compte ATTABL');
  });
});

describe('actionResendActivation', () => {
  it('code de moins de 15 min, deux limites par restaurant, nouveau lien rendu', async () => {
    const res = await actionResendActivation(ID);
    expect(requireSuperAdmin).toHaveBeenCalledWith({ recentWithinSeconds: 15 * 60 });
    expect(resendCheck).toHaveBeenCalledWith(`activation:${ID}`);
    expect(envoi).toHaveBeenCalledWith(`activation:${ID}`);
    expect(res).toMatchObject({ success: true, mode: 'activation' });
  });

  it('limite horaire atteinte: rien n est envoye', async () => {
    resendCheck.mockResolvedValue({ success: false });
    expect((await actionResendActivation(ID)).error).toBeTruthy();
    expect(clientService.resendActivation).not.toHaveBeenCalled();
  });

  it('echec du renvoi: le creneau d une minute est libere', async () => {
    clientService.resendActivation.mockRejectedValue(new ServiceError('boom', 'INTERNAL'));
    expect((await actionResendActivation(ID)).error).toBeTruthy();
    expect(liberer).toHaveBeenCalledWith(`activation:${ID}`);
  });

  it('identifiant invalide: refus avant toute limite', async () => {
    expect((await actionResendActivation('pas-un-uuid')).error).toBeTruthy();
    expect(resendCheck).not.toHaveBeenCalled();
  });
});
