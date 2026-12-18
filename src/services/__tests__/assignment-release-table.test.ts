import { describe, it, expect } from 'vitest';
import { createAssignmentService } from '../assignment.service';
import { createFakeSupabase } from './helpers/fake-supabase';

const assignment = (
  id: string,
  tenant: string,
  tableId: string,
  endedAt: string | null = null,
) => ({
  id,
  tenant_id: tenant,
  table_id: tableId,
  server_id: 's1',
  ended_at: endedAt,
});

function world() {
  return createFakeSupabase({
    // Tenant-B rows come FIRST: a lookup or an update that forgets the tenant
    // filter hits them and the witnesses below fail.
    tables: [
      { id: 't9', tenant_id: 'tenant-B', table_number: 'SAL-1' },
      { id: 't1', tenant_id: 'tenant-A', table_number: 'SAL-1' },
      { id: 't2', tenant_id: 'tenant-A', table_number: 'SAL-2' },
    ],
    table_assignments: [
      assignment('a9', 'tenant-B', 't9'),
      // Same table id as tenant-A's, other tenant: only the UPDATE tenant
      // filter protects it.
      assignment('a9b', 'tenant-B', 't1'),
      assignment('a1', 'tenant-A', 't1'),
      assignment('a2', 'tenant-A', 't2'),
      assignment('old', 'tenant-A', 't1', '2026-01-01T00:00:00.000Z'),
    ],
  });
}

const ended = (db: ReturnType<typeof world>['db'], id: string) =>
  db.table_assignments.find((a) => a.id === id)?.ended_at;

describe('assignment.service releaseForTableNumber (TZ-02)', () => {
  it('ends the active assignment of that table only', async () => {
    const { client, db } = world();
    await createAssignmentService(client).releaseForTableNumber('tenant-A', 'SAL-1');
    expect(ended(db, 'a1')).toEqual(expect.any(String));
    // witnesses: another table, another tenant (same number) and history untouched
    expect(ended(db, 'a2')).toBeNull();
    expect(ended(db, 'a9')).toBeNull();
    expect(ended(db, 'a9b')).toBeNull();
    expect(ended(db, 'old')).toBe('2026-01-01T00:00:00.000Z');
  });

  it('is a no-op for an unknown table number', async () => {
    const { client, db } = world();
    await createAssignmentService(client).releaseForTableNumber('tenant-A', 'NOPE');
    expect(db.table_assignments.every((a) => a.id === 'old' || a.ended_at === null)).toBe(true);
  });
});
