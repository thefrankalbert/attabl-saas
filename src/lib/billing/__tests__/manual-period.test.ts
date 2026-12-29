import { describe, expect, it } from 'vitest';
import { expectedManualAmount, manualAmountMajor, previewManualPeriod } from '../manual-period';
import fr from '@/messages/fr-FR.json';
import en from '@/messages/en-US.json';

// Memes cas que supabase/tests/rls/activation_manuelle_abonnement.test.sql et
// paiement_attendu_abonnement.test.sql :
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

  it('essai prolonge en attendant : du debut garde par l attente, deja passe ou non', () => {
    const p = previewManualPeriod(
      {
        status: 'trial',
        plan: 'starter',
        periodEnd: null,
        trialEndsAt: '2027-01-10T09:00:00Z',
        waitStart: '2026-12-20T09:00:00Z',
      },
      'starter',
      6,
      NOW,
    );
    expect(p.start.toISOString()).toBe('2026-12-20T09:00:00.000Z');
    expect(p.end.toISOString()).toBe('2027-06-20T09:00:00.000Z');
  });

  it.each([
    [1, NOW.toISOString(), '2026-10-20T09:00:00.000Z'],
    [3, '2026-10-20T09:00:00.000Z', null],
  ])('attente de 68 jours, %i mois payes', (months, start, forgiven) => {
    const p = previewManualPeriod(
      {
        status: 'trial',
        plan: 'starter',
        periodEnd: null,
        trialEndsAt: '2027-01-10T09:00:00Z',
        waitStart: '2026-10-20T09:00:00Z',
      },
      'starter',
      months,
      NOW,
    );
    expect(p.start.toISOString()).toBe(start);
    expect(p.forgivenSince?.toISOString() ?? null).toBe(forgiven);
    expect(p.end > NOW).toBe(true);
  });

  it('gele puis rouvert en attendant le renouvellement : part de la reouverture', () => {
    const p = previewManualPeriod(
      {
        status: 'active',
        plan: 'pro',
        periodEnd: new Date(NOW.getTime() - 20 * 86_400_000).toISOString(),
        trialEndsAt: null,
        waitStart: new Date(NOW.getTime() - 5 * 86_400_000).toISOString(),
        periodPaid: true,
      },
      'pro',
      1,
      NOW,
    );
    expect(p.start.getTime()).toBe(NOW.getTime() - 5 * 86_400_000);
    expect(p.forgivenSince).toBeNull();
  });

  it('fin calee sur le 31 : fevrier s arrete au 28, mars revient au 31', () => {
    const p = previewManualPeriod(
      {
        status: 'active',
        plan: 'pro',
        periodEnd: '2027-02-28T09:00:00Z',
        trialEndsAt: null,
        periodPaid: true,
        anchorDay: 31,
      },
      'pro',
      1,
      NOW,
    );
    expect(p.end.toISOString()).toBe('2027-03-31T09:00:00.000Z');
  });

  it('service coupe avec une fin future (remboursement) : maintenant', () => {
    const p = previewManualPeriod(
      { status: 'frozen', plan: 'pro', periodEnd: '2027-01-31T08:00:00Z', trialEndsAt: null },
      'pro',
      1,
      NOW,
    );
    expect(p.start.toISOString()).toBe(NOW.toISOString());
  });

  it('essai deja fini : maintenant, meme si une attente traine', () => {
    const p = previewManualPeriod(
      {
        status: 'trial',
        plan: 'starter',
        periodEnd: null,
        trialEndsAt: '2026-12-26T09:00:00Z',
        waitStart: '2026-12-20T09:00:00Z',
      },
      'starter',
      1,
      NOW,
    );
    expect(p.start.toISOString()).toBe(NOW.toISOString());
  });

  it.each([
    ['payee, jamais coupee : du jour de fin', true, 'active', '2026-12-25T09:00:00.000Z'],
    ['fin sans paiement enregistre : maintenant', false, 'active', NOW.toISOString()],
    ['coupee : maintenant', true, 'frozen', NOW.toISOString()],
  ])('periode finie, %s', (_nom, periodPaid, status, start) => {
    const p = previewManualPeriod(
      { status, plan: 'pro', periodEnd: '2026-12-25T09:00:00Z', trialEndsAt: null, periodPaid },
      'business',
      1,
      NOW,
    );
    expect(p.start.toISOString()).toBe(start);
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
