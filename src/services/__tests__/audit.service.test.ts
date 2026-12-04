import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

const { loggerError } = vi.hoisted(() => ({ loggerError: vi.fn() }));
vi.mock('@/lib/logger', () => ({
  logger: { error: loggerError, warn: vi.fn(), info: vi.fn() },
}));

import { createAuditService } from '../audit.service';

const insert = vi.fn();
const from = vi.fn();
const rpc = vi.fn();

function clientReturning(result: { error: unknown }): SupabaseClient {
  insert.mockImplementation(async () => result);
  from.mockImplementation(() => ({ insert }));
  return { from, rpc } as unknown as SupabaseClient;
}

beforeEach(() => {
  loggerError.mockClear();
  insert.mockReset();
  from.mockReset();
  rpc.mockReset();
});

describe('createAuditService.log (B30)', () => {
  it('journalise un refus d insertion rendu dans error, sans lever', async () => {
    const audit = createAuditService(clientReturning({ error: { code: '23514' } }), {
      tenantId: 't1',
    });
    await expect(
      audit.log({ action: 'update', entityType: 'setting', entityId: 's1' }),
    ).resolves.toBeUndefined();
    expect(loggerError).toHaveBeenCalledWith(
      'Audit log insert refused',
      { code: '23514' },
      expect.objectContaining({ action: 'update', entityType: 'setting', entityId: 's1' }),
    );
  });

  it('temoin: une insertion reussie ne journalise rien', async () => {
    const audit = createAuditService(clientReturning({ error: null }), { tenantId: 't1' });
    await audit.log({ action: 'create', entityType: 'menu' });
    expect(loggerError).not.toHaveBeenCalled();
  });
});

describe('createAuditService: ecriture par le serveur seulement (C1)', () => {
  it('insere dans audit_log avec l auteur fourni par le serveur, sans fonction RPC', async () => {
    const audit = createAuditService(clientReturning({ error: null }), {
      tenantId: 't1',
      userId: 'u1',
      userEmail: 'a@b.test',
      userRole: 'owner',
    });
    await audit.log({ action: 'update', entityType: 'setting', entityId: 's1', newData: { a: 1 } });
    expect(from).toHaveBeenCalledWith('audit_log');
    expect(insert).toHaveBeenCalledWith({
      tenant_id: 't1',
      user_id: 'u1',
      user_email: 'a@b.test',
      user_role: 'owner',
      action: 'update',
      entity_type: 'setting',
      entity_id: 's1',
      old_data: null,
      new_data: { a: 1 },
      metadata: null,
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('une action journalise toujours, meme apres 120 lignes dans la minute', async () => {
    const audit = createAuditService(clientReturning({ error: null }), {
      tenantId: 't1',
      userId: 'u1',
    });
    for (let i = 0; i < 125; i += 1) {
      await audit.log({ action: 'update', entityType: 'order', entityId: `o${i}` });
    }
    // La 121e ligne et les suivantes sont ecrites comme les autres: plus de
    // plafond par personne qu'un membre pourrait saturer.
    expect(insert).toHaveBeenCalledTimes(125);
    expect(insert).toHaveBeenLastCalledWith(expect.objectContaining({ entity_id: 'o124' }));
    expect(loggerError).not.toHaveBeenCalled();
  });

  it('logOrThrow leve si la base refuse la ligne', async () => {
    const audit = createAuditService(clientReturning({ error: { code: '23514' } }), {
      tenantId: 't1',
    });
    await expect(audit.logOrThrow({ action: 'delete', entityType: 'order' })).rejects.toThrow();
  });

  it('temoin: logOrThrow passe quand la base accepte', async () => {
    const audit = createAuditService(clientReturning({ error: null }), { tenantId: 't1' });
    await expect(
      audit.logOrThrow({ action: 'delete', entityType: 'order' }),
    ).resolves.toBeUndefined();
  });
});
