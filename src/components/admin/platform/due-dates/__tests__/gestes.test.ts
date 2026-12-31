import { describe, expect, it } from 'vitest';
import { cas, echeance, jour, NOW, restaurant } from '../../espace/__tests__/fixtures';
import { canKeepOpen, canRecordPayment, mainGesture } from '../presentation';

// Un meme etat donne le meme geste partout : toutes les pages lisent `mainGesture`.
const gestes = (nom: string) => {
  const { tenant, due } = cas(nom);
  if (!due) throw new Error(`${nom} n'est pas suivi`);
  return {
    principal: mainGesture(due, tenant, NOW),
    paiement: canRecordPayment(due, tenant),
    garder: canKeepOpen(due, tenant, NOW),
  };
};

describe('le geste principal, etat par etat', () => {
  it.each([
    ['aJour', null, true, false],
    ['finitBientot', { key: 'keep_open', gesture: 'keep_open' }, true, true],
    ['impayeOuvert', { key: 'renew', gesture: 'renew' }, true, true],
    ['impayeFerme', { key: 'renew', gesture: 'renew' }, true, true],
    ['attendu', { key: 'recordPayment', gesture: 'renew' }, true, true],
    ['orangeMoney', { key: 'confirm_payment', gesture: 'confirm_payment' }, false, true],
    ['essaiLoin', null, true, true],
    ['essaiFinit', { key: 'keep_open', gesture: 'keep_open' }, true, true],
    ['essaiFini', { key: 'reopen', gesture: 'keep_open' }, true, true],
    // La suspension se leve d'abord : ni paiement ni prolongation avant.
    ['suspendu', { key: 'reactivate', gesture: 'lift_suspension' }, false, false],
    ['suspenduGele', { key: 'liftSuspension', gesture: 'lift_suspension' }, false, false],
    // Une carte ou un litige ne se saisit jamais a la main.
    ['litige', null, false, false],
    ['carteAJour', null, false, false],
    ['carteRefusee', null, false, false],
  ])('%s', (nom, principal, paiement, garder) => {
    expect(gestes(nom)).toEqual({ principal, paiement, garder });
  });

  it('"Garder ouvert" ne se propose plus a 30 jours : rien ne prolongerait', () => {
    const essai = (jours: number) => {
      const tenant = restaurant({
        subscription_status: 'trial',
        subscription_current_period_end: null,
        trial_ends_at: jour(jours),
      });
      return canKeepOpen(echeance(tenant)!, tenant, NOW);
    };
    expect(essai(29)).toBe(true);
    expect(essai(30)).toBe(false);
  });

  it('sans la ligne du restaurant, "Garder ouvert" ne se propose pas', () => {
    const { due } = cas('finitBientot');
    expect(mainGesture(due!, undefined, NOW)).toEqual({ key: 'renew', gesture: 'renew' });
    expect(canKeepOpen(due!, undefined, NOW)).toBe(false);
  });
});
