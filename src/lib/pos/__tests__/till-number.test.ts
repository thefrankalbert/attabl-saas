// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  currentDayStart,
  msUntilNextDay,
  readStoredDayStart,
  readTillNumber,
  writeTillNumber,
} from '../till-number';

const at = (iso: string) => Date.parse(iso);
// Benin (UTC+1), journee de service a 06:00 : 05:00 UTC.
const DAY = at('2026-12-30T05:00:00Z');

describe('till-number', () => {
  beforeEach(() => localStorage.clear());

  it('garde sa suite apres minuit UTC, tant que la soiree de service dure', () => {
    writeTillNumber('t', 42, DAY, at('2026-12-30T23:30:00Z'));
    expect(readTillNumber('t', DAY, at('2026-12-31T02:00:00Z'))).toBe(42);
  });

  it('repart a 1 a la nouvelle journee de service, meme caisse restee ouverte', () => {
    writeTillNumber('t', 42, DAY, at('2026-12-31T04:59:00Z'));
    expect(readTillNumber('t', DAY, at('2026-12-31T05:00:00Z'))).toBe(1);
  });

  it('appareil neuf, journee jamais lue : repli sur minuit UTC, donc jamais sans fin', () => {
    writeTillNumber('t', 7, null, at('2026-12-30T12:00:00Z'));
    expect(readStoredDayStart('t')).toBeNull();
    expect(readTillNumber('t', null, at('2026-12-30T23:00:00Z'))).toBe(7);
    expect(readTillNumber('t', null, at('2026-12-31T01:00:00Z'))).toBe(1);
  });

  it('chaque restaurant a son numero ; ancien format ou valeur abimee : 1', () => {
    writeTillNumber('t', 7, DAY, DAY);
    expect(readTillNumber('autre', DAY, DAY)).toBe(1);
    localStorage.setItem('pos_order_t', JSON.stringify({ date: '2026-12-30', number: 9 }));
    expect(readTillNumber('t', DAY, DAY)).toBe(1);
    localStorage.setItem('pos_order_t', '{');
    expect(readTillNumber('t', DAY, DAY)).toBe(1);
  });

  it('calcule la journee en cours et la prochaine bascule', () => {
    const now = at('2027-01-01T04:00:00Z');
    expect(currentDayStart(DAY, now)).toBe(at('2026-12-31T05:00:00Z'));
    expect(msUntilNextDay(DAY, now)).toBe(3_600_000);
  });
});
