import { describe, expect, it } from 'vitest';
import type { CollectedMonth } from '@/services/platform-dashboard.service';
import type { ClientPayment } from '@/services/client-history.service';
import {
  deviseCourbe,
  ecart,
  estVide,
  graduations,
  manquants,
  moisVedette,
  sommesDe,
} from '../montants';
import { totalPaye } from '../total-paye';
import { changer, LISTE_VIDE } from '../use-liste';

const mois = (fcfa: number, eur = 0, usd = 0): CollectedMonth => ({
  month: '2026-12',
  fcfa,
  eur,
  usd,
});

describe('les sommes', () => {
  it('les devises ne s additionnent pas, et rien reste zero franc', () => {
    expect(sommesDe(mois(39000, 5000))).toEqual([
      { montant: 39000, devise: 'XOF' },
      { montant: 5000, devise: 'EUR' },
    ]);
    expect(sommesDe(mois(0, 0, 900))).toEqual([{ montant: 900, devise: 'USD' }]);
    expect(sommesDe(mois(0))).toEqual([{ montant: 0, devise: 'XOF' }]);
    expect(estVide(mois(0))).toBe(true);
    expect(estVide(mois(0, 1))).toBe(false);
  });

  it('dit combien de montants manquent', () => {
    const attendu = { amounts: mois(1000), restaurants: 4, unknown: 2, byCard: 1 };
    expect(manquants(attendu)).toBe(3);
  });

  it('pas de pourcentage sans mois precedent, ni entre deux devises', () => {
    expect(ecart([mois(100), mois(150)])).toBe(50);
    expect(ecart([mois(200), mois(0)])).toBe(-100);
    expect(ecart([mois(0), mois(150)])).toBeNull();
    expect(ecart([mois(100, 5), mois(150)])).toBeNull();
    expect(ecart([mois(150)])).toBeNull();
  });
});

describe('la courbe', () => {
  it('des graduations rondes qui couvrent le maximum', () => {
    expect(graduations(0)).toEqual([0]);
    expect(graduations(1_100_000)).toEqual([0, 500_000, 1_000_000, 1_500_000]);
    for (const max of [1, 7, 39_000, 894_000, 12_345_678]) {
      expect(graduations(max).at(-1)).toBeGreaterThanOrEqual(max);
    }
  });

  it('suit les FCFA, sinon la devise encaissee', () => {
    expect(deviseCourbe([mois(1, 900)])).toBe('fcfa');
    expect(deviseCourbe([mois(0), mois(0, 900)])).toBe('eur');
    expect(deviseCourbe([mois(0)])).toBe('fcfa');
  });

  it('la bulle se pose sur un mois paye, ou nulle part', () => {
    expect(moisVedette([1, 1, 1, 1, 1])).toBe(3);
    expect(moisVedette([0, 5, 0, 0, 0])).toBe(1);
    expect(moisVedette([0, 0])).toBe(-1);
  });
});

it('le total paye suit ce qui a ete recu, pas ce qui etait demande', () => {
  const paiement = (champs: Partial<ClientPayment>) =>
    ({ amount: 39000, received_amount: null, currency: 'XOF', ...champs }) as ClientPayment;
  expect(
    totalPaye([
      paiement({}),
      paiement({ received_amount: 35000, currency: 'XAF' }),
      paiement({ amount: 9900, currency: 'EUR' }),
    ]),
  ).toEqual([
    { montant: 74000, devise: 'XOF' },
    { montant: 9900, devise: 'EUR' },
  ]);
  expect(totalPaye([])).toEqual([{ montant: 0, devise: 'XOF' }]);
});

it('changer un filtre ramene a la premiere page', () => {
  const loin = { ...LISTE_VIDE, page: 2, montres: 30 };
  expect(changer(loin, { groupe: 'closed' })).toEqual({ ...LISTE_VIDE, groupe: 'closed' });
});
