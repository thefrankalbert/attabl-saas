import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { logger } from '@/lib/logger';
import { journaliserTenantIntrouvable } from '../tenant-introuvable';

/**
 * Sentry ATTABL-SAAS-4K / 4H: un client Stripe sans restaurant n'est pas une
 * panne. Une lecture qui echoue, si.
 */
describe('journaliserTenantIntrouvable', () => {
  beforeEach(() => vi.clearAllMocks());

  it('aucune ligne (PGRST116): info seulement', () => {
    journaliserTenantIntrouvable(
      'X: tenant not found',
      { customerId: 'cus_1' },
      { code: 'PGRST116' },
    );
    expect(logger.info).toHaveBeenCalledWith('X: tenant not found', { customerId: 'cus_1' });
    expect(logger.warn).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('pas d erreur et pas de ligne: info seulement', () => {
    journaliserTenantIntrouvable('X: tenant not found', { customerId: 'cus_1' }, null);
    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('TEMOIN: lecture en echec (base injoignable): reste une erreur', () => {
    journaliserTenantIntrouvable('X: tenant not found', { customerId: 'cus_1' }, { code: '08006' });
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.info).not.toHaveBeenCalled();
  });
});
