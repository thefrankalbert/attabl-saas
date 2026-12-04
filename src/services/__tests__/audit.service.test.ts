import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

const { loggerError } = vi.hoisted(() => ({ loggerError: vi.fn() }));
vi.mock('@/lib/logger', () => ({
  logger: { error: loggerError, warn: vi.fn(), info: vi.fn() },
}));

import { createAuditService } from '../audit.service';

const rpc = vi.fn();
const from = vi.fn();

function clientReturning(result: { error: unknown }): SupabaseClient {
  rpc.mockImplementation(async () => result);
  return { rpc, from } as unknown as SupabaseClient;
}

describe('createAuditService.log (B30)', () => {
  beforeEach(() => {
    loggerError.mockClear();
    rpc.mockReset();
    from.mockReset();
  });

  it('journalise un refus d insertion rendu dans error, sans lever', async () => {
    const audit = createAuditService(clientReturning({ error: { code: '42501' } }), {
      tenantId: 't1',
    });
    await expect(
      audit.log({ action: 'update', entityType: 'setting', entityId: 's1' }),
    ).resolves.toBeUndefined();
    expect(loggerError).toHaveBeenCalledWith(
      'Audit log insert refused',
      { code: '42501' },
      expect.objectContaining({ action: 'update', entityType: 'setting', entityId: 's1' }),
    );
  });

  it('temoin: une insertion reussie ne journalise rien', async () => {
    const audit = createAuditService(clientReturning({ error: null }), { tenantId: 't1' });
    await audit.log({ action: 'create', entityType: 'menu' });
    expect(loggerError).not.toHaveBeenCalled();
  });
});

describe('createAuditService: ecriture par la fonction bornee (S6)', () => {
  beforeEach(() => {
    rpc.mockReset();
    from.mockReset();
  });

  it('ecrit par ecrire_journal_audit, jamais par insertion directe', async () => {
    const audit = createAuditService(clientReturning({ error: null }), {
      tenantId: 't1',
      userId: 'u1',
      userEmail: 'a@b.test',
      userRole: 'owner',
    });
    await audit.log({ action: 'update', entityType: 'setting', entityId: 's1', newData: { a: 1 } });
    expect(rpc).toHaveBeenCalledWith('ecrire_journal_audit', {
      p_tenant_id: 't1',
      p_action: 'update',
      p_entity_type: 'setting',
      p_entity_id: 's1',
      p_old_data: null,
      p_new_data: { a: 1 },
      p_metadata: null,
      p_user_id: 'u1',
      p_user_email: 'a@b.test',
      p_user_role: 'owner',
    });
    expect(from).not.toHaveBeenCalled();
  });

  it('logOrThrow leve si la fonction refuse la ligne', async () => {
    const audit = createAuditService(clientReturning({ error: { code: '22023' } }), {
      tenantId: 't1',
    });
    await expect(audit.logOrThrow({ action: 'delete', entityType: 'order' })).rejects.toThrow();
  });

  it('temoin: logOrThrow passe quand la fonction accepte', async () => {
    const audit = createAuditService(clientReturning({ error: null }), { tenantId: 't1' });
    await expect(
      audit.logOrThrow({ action: 'delete', entityType: 'order' }),
    ).resolves.toBeUndefined();
  });
});
