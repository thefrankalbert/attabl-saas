import { describe, it, expect } from 'vitest';
import { dashboardRangeBounds, inclusiveEnd } from '../range';

// Douala: UTC+1 sans heure d'ete. Journee de service qui commence a 06:00 (offset 6 h)
// ou a minuit (offset 0). Les assertions ne dependent pas du fuseau de la machine.
const TZ = 'Africa/Douala';
const H = 3_600_000;
// 15 mars 2026, 10 h 00 UTC = 11 h 00 a Douala.
const NOW = new Date('2026-03-15T10:00:00.000Z');
const MIDNIGHT_TODAY = new Date('2026-03-14T23:00:00.000Z');

describe('dashboardRangeBounds (minuit)', () => {
  it('today: de minuit du restaurant a maintenant (fin exclue = maintenant + 1 ms)', () => {
    const { start, endExclusive } = dashboardRangeBounds('today', TZ, 0, NOW);
    expect(start.toISOString()).toBe(MIDNIGHT_TODAY.toISOString());
    expect(endExclusive.getTime()).toBe(NOW.getTime() + 1);
  });

  it('yesterday: la journee precedente ENTIERE, fin exclue = debut d aujourd hui', () => {
    const { start, endExclusive } = dashboardRangeBounds('yesterday', TZ, 0, NOW);
    expect(start.getTime()).toBe(MIDNIGHT_TODAY.getTime() - 24 * H);
    expect(endExclusive.toISOString()).toBe(MIDNIGHT_TODAY.toISOString());
  });

  it('7d: commence 6 journees avant aujourd hui', () => {
    const { start } = dashboardRangeBounds('7d', TZ, 0, NOW);
    expect(start.getTime()).toBe(MIDNIGHT_TODAY.getTime() - 6 * 24 * H);
  });

  it('30d: commence 29 journees avant aujourd hui', () => {
    const { start } = dashboardRangeBounds('30d', TZ, 0, NOW);
    expect(start.getTime()).toBe(MIDNIGHT_TODAY.getTime() - 29 * 24 * H);
  });
});

describe('dashboardRangeBounds (journee de service a 06:00)', () => {
  it('a 11 h, la journee de service a commence a 06:00 le meme jour', () => {
    const { start } = dashboardRangeBounds('today', TZ, 6 * H, NOW);
    expect(start.toISOString()).toBe('2026-03-15T05:00:00.000Z');
  });

  it('a 02 h (avant la bascule), on est encore dans la journee de la veille', () => {
    const at2am = new Date('2026-03-15T01:00:00.000Z'); // 02 h a Douala
    const { start } = dashboardRangeBounds('today', TZ, 6 * H, at2am);
    expect(start.toISOString()).toBe('2026-03-14T05:00:00.000Z');
  });
});

describe('inclusiveEnd', () => {
  it('rend la derniere milliseconde de la periode (fin exclue - 1 ms)', () => {
    const { endExclusive } = dashboardRangeBounds('yesterday', TZ, 0, NOW);
    expect(inclusiveEnd(endExclusive).toISOString()).toBe('2026-03-14T22:59:59.999Z');
  });

  it('periode ouverte: la fin inclusive est maintenant', () => {
    const { endExclusive } = dashboardRangeBounds('today', TZ, 0, NOW);
    expect(inclusiveEnd(endExclusive).getTime()).toBe(NOW.getTime());
  });
});
