import { describe, it, expect } from 'vitest';
import { createOrderService } from '../order.service';
import { createFakeSupabase, type Result } from './helpers/fake-supabase';

// TZ-02: when a session closes by itself (paid table freed after the delay, or
// the kitchen/floor gesture), the server assignment of that table ends too, so
// the next guests do not inherit the previous server. Tenant-B rows come FIRST.
const OLD = '2020-01-01T00:00:00.000Z';

function world(outcome: string) {
  return createFakeSupabase(
    {
      table_sessions: [
        { id: 's9', tenant_id: 'tenant-B', table_number: 'SAL-1', status: 'open', opened_at: OLD },
        { id: 's1', tenant_id: 'tenant-A', table_number: 'SAL-1', status: 'open', opened_at: OLD },
      ],
      tables: [
        { id: 't9', tenant_id: 'tenant-B', table_number: 'SAL-1' },
        { id: 't1', tenant_id: 'tenant-A', table_number: 'SAL-1' },
      ],
      table_assignments: [
        { id: 'a9', tenant_id: 'tenant-B', table_id: 't9', server_id: 's', ended_at: null },
        { id: 'a1', tenant_id: 'tenant-A', table_id: 't1', server_id: 's', ended_at: null },
      ],
    },
    { rpc: { close_table_session_if_settled: (): Result => ({ data: outcome, error: null }) } },
  );
}
const ended = (db: Record<string, Record<string, unknown>[]>, id: string) =>
  db.table_assignments.find((a) => a.id === id)?.ended_at;

describe('session closed by the system ends the assignment (TZ-02)', () => {
  it('auto-release ends this tenant table assignment only', async () => {
    const { client, db } = world('closed');
    await createOrderService(client).releaseStaleSessions('tenant-A');
    expect(ended(db, 'a1')).toEqual(expect.any(String));
    expect(ended(db, 'a9')).toBeNull();
  });

  it('witness: a session that stays open keeps its assignment', async () => {
    const { client, db } = world('unsettled');
    await createOrderService(client).releaseStaleSessions('tenant-A');
    expect(ended(db, 'a1')).toBeNull();
  });
});
