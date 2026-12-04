import { describe, expect, it } from 'vitest';
import { trialExportOpenUntil } from '../trial-end-window';

const END = '2026-12-10T12:00:00.000Z';
const H = 60 * 60 * 1000;
const at = (hoursAfterEnd: number) => Date.parse(END) + hoursAfterEnd * H;
const frozenTrial = {
  subscription_status: 'frozen',
  freeze_reason: 'trial_expired',
  trial_ends_at: END,
};

describe('trialExportOpenUntil (3 jours apres le gel d un essai)', () => {
  it('ouvert apres un gel de fin d essai, ferme 12 h + 24 h + 3 jours apres la fin', () => {
    const until = '2026-12-15T00:00:00.000Z';
    expect(trialExportOpenUntil(frozenTrial, at(1))).toBe(until);
    expect(trialExportOpenUntil(frozenTrial, at(36 + 72 - 1))).toBe(until);
    // Pire cas: gel 36 h apres la fin, il reste encore 3 jours pleins.
    expect(Date.parse(until) - at(36)).toBe(72 * H);
  });

  it('ferme a la fin de la fenetre (temoin negatif)', () => {
    expect(trialExportOpenUntil(frozenTrial, at(36 + 72))).toBeNull();
  });

  it('essai expire pas encore gele: ouvert', () => {
    expect(
      trialExportOpenUntil({ subscription_status: 'trial', trial_ends_at: END }, at(2)),
    ).not.toBeNull();
  });

  it('essai en cours: ferme', () => {
    expect(
      trialExportOpenUntil({ subscription_status: 'trial', trial_ends_at: END }, at(-1)),
    ).toBeNull();
  });

  it('gel pour une autre cause (impaye, litige): ferme', () => {
    for (const freeze_reason of ['past_due_overdue', 'dispute', 'refund', null]) {
      expect(trialExportOpenUntil({ ...frozenTrial, freeze_reason }, at(1))).toBeNull();
    }
  });

  it('restaurant abonne ou sans date de fin: ferme', () => {
    expect(
      trialExportOpenUntil({ ...frozenTrial, subscription_status: 'active' }, at(1)),
    ).toBeNull();
    expect(trialExportOpenUntil({ ...frozenTrial, trial_ends_at: null }, at(1))).toBeNull();
  });
});
