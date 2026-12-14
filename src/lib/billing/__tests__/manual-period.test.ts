import { describe, expect, it } from 'vitest';
import { expectedManualAmount, manualAmountMajor, previewManualPeriod } from '../manual-period';
import fr from '@/messages/fr-FR.json';
import en from '@/messages/en-US.json';

// Memes cas que supabase/tests/rls/activation_manuelle_abonnement.test.sql :
// l'apercu doit annoncer la periode que la fonction SQL enregistre.
const NOW = new Date('2026-12-27T10:00:00Z');

describe('previewManualPeriod', () => {
  it('essai en cours : de la fin de l essai a fin d essai + N mois', () => {
    const p = previewManualPeriod(
      { status: 'trial', plan: 'starter', periodEnd: null, trialEndsAt: '2027-01-10T09:00:00Z' },
      'business',
      1,
      NOW,
    );
    expect(p.start.toISOString()).toBe('2027-01-10T09:00:00.000Z');
    expect(p.end.toISOString()).toBe('2027-02-10T09:00:00.000Z');
  });

  it('meme formule : prolonge depuis la fin en cours, ancre sur le 31', () => {
    const p = previewManualPeriod(
      { status: 'active', plan: 'pro', periodEnd: '2027-01-31T08:00:00Z', trialEndsAt: null },
      'pro',
      12,
      NOW,
    );
    expect(p.start.toISOString()).toBe('2027-01-31T08:00:00.000Z');
    expect(p.end.toISOString()).toBe('2028-01-31T08:00:00.000Z');
  });

  it('autre formule : commence maintenant (temoin de la regle precedente)', () => {
    const p = previewManualPeriod(
      { status: 'active', plan: 'pro', periodEnd: '2027-01-31T08:00:00Z', trialEndsAt: null },
      'business',
      1,
      NOW,
    );
    expect(p.start.toISOString()).toBe(NOW.toISOString());
    expect(p.end.toISOString()).toBe('2027-01-27T10:00:00.000Z');
  });

  it('31 janvier + 1 mois : dernier jour de fevrier', () => {
    const p = previewManualPeriod(
      { status: 'frozen', plan: null, periodEnd: null, trialEndsAt: null },
      'starter',
      1,
      new Date('2027-01-31T12:00:00Z'),
    );
    expect(p.end.toISOString()).toBe('2027-02-28T12:00:00.000Z');
  });
});

describe('expectedManualAmount', () => {
  it('N mois = N fois le mensuel, 12 mois = annuel', () => {
    expect(expectedManualAmount('starter', 3, 'XOF')).toBe(117000);
    expect(expectedManualAmount('pro', 12, 'XAF')).toBe(804000);
  });
  it('EUR et USD : pas de tarif catalogue', () => {
    expect(expectedManualAmount('pro', 1, 'EUR')).toBeNull();
  });
});

describe('manualAmountMajor', () => {
  it('centimes -> euros, FCFA inchanges', () => {
    expect(manualAmountMajor(5000, 'EUR')).toBe(50);
    expect(manualAmountMajor(5000, 'XOF')).toBe(5000);
  });
});

// Une nouvelle activation de la meme formule AJOUTE des mois : elle ne corrige
// pas une prolongation en trop. L'ecran de confirmation ne doit pas la proposer.
describe('texte de confirmation (correction d une erreur)', () => {
  it('renvoie vers le responsable technique, jamais vers une nouvelle activation', () => {
    const textFr = fr.admin.platform.manualSubscription.confirmIrreversible;
    const textEn = en.admin.platform.manualSubscription.confirmIrreversible;
    expect(textFr).toContain('ne refaites pas d');
    expect(textFr).toContain('responsable technique');
    expect(textFr).not.toContain('nouvelle référence');
    expect(textEn).toContain('do not activate again');
    expect(textEn).not.toContain('new reference');
  });
});
