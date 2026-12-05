import { describe, expect, it } from 'vitest';
import { readySinceFor } from '../kds-ticket.config';

const NOW = Date.parse('2026-12-05T12:00:00Z');
const minutesAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

describe('readySinceFor', () => {
  it('compte les minutes depuis ready_at pour un ticket pret', () => {
    const r = readySinceFor(
      { status: 'ready', created_at: minutesAgo(30), ready_at: minutesAgo(4) },
      NOW,
    );
    expect(r).toMatchObject({ kind: 'ready', minutes: 4, tone: 'warn' });
  });

  it('reste neutre avant le retard, rouge au double du retard', () => {
    const calm = readySinceFor(
      { status: 'ready', created_at: minutesAgo(10), ready_at: minutesAgo(1) },
      NOW,
    );
    const urgent = readySinceFor(
      { status: 'ready', created_at: minutesAgo(30), ready_at: minutesAgo(12) },
      NOW,
    );
    expect(calm?.tone).toBe('muted');
    expect(urgent?.tone).toBe('urgent');
  });

  it("n'affiche rien hors statut pret (temoin negatif)", () => {
    for (const status of ['pending', 'preparing', 'delivered'] as const) {
      expect(
        readySinceFor({ status, created_at: minutesAgo(30), ready_at: minutesAgo(4) }, NOW),
      ).toBeNull();
    }
  });

  it("n'affiche rien sans ready_at plutot qu'une duree fausse", () => {
    expect(readySinceFor({ status: 'ready', created_at: minutesAgo(30) }, NOW)).toBeNull();
    expect(
      readySinceFor({ status: 'ready', created_at: minutesAgo(30), ready_at: null }, NOW),
    ).toBeNull();
  });
});
