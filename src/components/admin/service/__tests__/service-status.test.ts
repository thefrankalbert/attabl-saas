import { describe, it, expect } from 'vitest';
import { buildTableVMs, formatTimeHHMM } from '../service-status';
import type { OpenTableSession } from '@/services/service-manager.service';
import type { Table, TableAssignment, Zone } from '@/types/admin.types';

function table(overrides: Partial<Table> & { id: string; table_number: string }): Table {
  return {
    is_active: true,
    capacity: 4,
    display_name: null,
    ...overrides,
  } as unknown as Table;
}

function zoneWith(tables: Table[]): Zone & { tables: Table[] } {
  return { id: 'z1', tables } as unknown as Zone & { tables: Table[] };
}

function assignment(tableId: string): TableAssignment {
  return {
    id: 'a1',
    table_id: tableId,
    server_id: 's1',
    started_at: '2026-07-03T18:00:00.000Z',
    ended_at: null,
  } as unknown as TableAssignment;
}

function session(tableNumber: string, openedAt: string): OpenTableSession {
  return { table_number: tableNumber, opened_at: openedAt };
}

describe('buildTableVMs', () => {
  it('lists tables by number whatever order the database returns', () => {
    const tables = ['T-10', 'T-2', 'T-1'].map((n) => table({ id: n, table_number: n }));
    const vms = buildTableVMs([zoneWith(tables)], [], []);
    expect(vms.map((vm) => vm.table.table_number)).toEqual(['T-1', 'T-2', 'T-10']);
  });

  it('marks a table occupied when it has an open session (the POS-order case)', () => {
    const t = table({ id: 't1', table_number: 'BAR-1' });
    const vms = buildTableVMs([zoneWith([t])], [], [session('BAR-1', '2026-07-03T19:12:00.000Z')]);
    expect(vms).toHaveLength(1);
    expect(vms[0].status).toBe('occupied');
    expect(vms[0].since).toBe('2026-07-03T19:12:00.000Z');
  });

  it('matches an open session by display_name too', () => {
    const t = table({ id: 't1', table_number: 'INT-5', display_name: 'Terrasse 5' });
    const vms = buildTableVMs(
      [zoneWith([t])],
      [],
      [session('Terrasse 5', '2026-07-03T20:00:00.000Z')],
    );
    expect(vms[0].status).toBe('occupied');
  });

  it('keeps a table assigned to a server but with no session FREE (TZ-02)', () => {
    const t = table({ id: 't1', table_number: 'BAR-1' });
    const vms = buildTableVMs([zoneWith([t])], [assignment('t1')], []);
    expect(vms[0].status).toBe('free');
    // the assignment stays available as its own information
    expect(vms[0].assignment?.id).toBe('a1');
    expect(vms[0].since).toBeUndefined();
  });

  it('is occupied from the session start when assigned AND a session is open', () => {
    const t = table({ id: 't1', table_number: 'BAR-1' });
    const vms = buildTableVMs(
      [zoneWith([t])],
      [assignment('t1')],
      [session('BAR-1', '2026-07-03T19:12:00.000Z')],
    );
    expect(vms[0].status).toBe('occupied');
    expect(vms[0].since).toBe('2026-07-03T19:12:00.000Z');
  });

  it('counts only the tables with a session as occupied (witness: assigned-only table is not)', () => {
    const a = table({ id: 't1', table_number: 'SAL-1' });
    const b = table({ id: 't2', table_number: 'SAL-2' });
    const vms = buildTableVMs(
      [zoneWith([a, b])],
      [assignment('t2')],
      [session('SAL-1', '2026-07-03T19:12:00.000Z')],
    );
    expect(vms.filter((v) => v.status === 'occupied').map((v) => v.table.id)).toEqual(['t1']);
    expect(vms.filter((v) => v.status === 'free').map((v) => v.table.id)).toEqual(['t2']);
  });

  it('is free when there is neither a session nor an assignment', () => {
    const t = table({ id: 't1', table_number: 'BAR-1' });
    const vms = buildTableVMs([zoneWith([t])], [], []);
    expect(vms[0].status).toBe('free');
    expect(vms[0].since).toBeUndefined();
  });

  it('skips inactive tables', () => {
    const t = table({ id: 't1', table_number: 'BAR-1', is_active: false });
    const vms = buildTableVMs([zoneWith([t])], [], [session('BAR-1', '2026-07-03T19:12:00.000Z')]);
    expect(vms).toHaveLength(0);
  });
});

describe('formatTimeHHMM', () => {
  it("donne l'heure du restaurant, pas celle de l'appareil", () => {
    const iso = '2026-12-25T23:05:00Z';
    expect(formatTimeHHMM(iso, 'Africa/Ouagadougou')).toBe('23:05');
    expect(formatTimeHHMM(iso, 'Africa/Ndjamena')).toBe('00:05');
  });
});
