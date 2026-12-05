import { describe, it, expect } from 'vitest';
import { groupByWeek, type ChannelDay } from '../week-buckets';

const day = (date: string, surplace = 1, emporter = 1): ChannelDay => ({
  date,
  surplace,
  emporter,
});

/** Jours consecutifs a partir d'une date AAAA-MM-JJ. */
function run(from: string, n: number): ChannelDay[] {
  const [y, m, d] = from.split('-').map(Number);
  return Array.from({ length: n }, (_, i) =>
    day(new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10)),
  );
}

describe('groupByWeek', () => {
  it('regroupe du lundi au dimanche, la date d une barre est le lundi', () => {
    // 2 mars 2026 = lundi.
    const weeks = groupByWeek(run('2026-03-02', 14));
    expect(weeks.map((w) => w.date)).toEqual(['2026-03-02', '2026-03-09']);
    expect(weeks.map((w) => w.surplace)).toEqual([7, 7]);
    expect(weeks.map((w) => w.partial)).toEqual([false, false]);
  });

  it('la premiere semaine est partielle si la serie ne commence pas un lundi', () => {
    // 4 mars 2026 = mercredi; 14 jours -> mercredi 4 au mardi 17.
    const weeks = groupByWeek(run('2026-03-04', 14));
    expect(weeks.map((w) => w.date)).toEqual(['2026-03-02', '2026-03-09', '2026-03-16']);
    expect(weeks[0].partial).toBe(true);
    expect(weeks[0].surplace).toBe(5);
    expect(weeks[1].partial).toBe(false);
    expect(weeks[2].partial).toBe(true);
    expect(weeks[2].surplace).toBe(2);
  });

  it('la derniere semaine est partielle si la serie ne finit pas un dimanche', () => {
    const weeks = groupByWeek(run('2026-03-02', 10));
    expect(weeks.map((w) => w.partial)).toEqual([false, true]);
  });

  it('ne decale jamais d un jour (pas de fuseau): 1er janvier a cheval sur deux annees', () => {
    // 29 decembre 2025 = lundi.
    const weeks = groupByWeek(run('2025-12-29', 7));
    expect(weeks).toHaveLength(1);
    expect(weeks[0].date).toBe('2025-12-29');
    expect(weeks[0].partial).toBe(false);
  });

  it('somme les deux canaux separement, et serie vide = aucune barre', () => {
    const weeks = groupByWeek([day('2026-03-02', 10, 3), day('2026-03-03', 5, 2)]);
    expect(weeks[0]).toMatchObject({ surplace: 15, emporter: 5 });
    expect(groupByWeek([])).toEqual([]);
  });
});
