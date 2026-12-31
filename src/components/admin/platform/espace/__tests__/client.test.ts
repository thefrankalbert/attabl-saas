import { describe, expect, it } from 'vitest';
import type { DueDate } from '@/lib/billing/due-dates';
import { countClients } from '@/services/platform-dashboard.service';
import type { PlatformUserRow } from '@/types/platform-admin.types';
import { canRecordPayment, mainGesture } from '../../due-dates/presentation';
import {
  alertesDe,
  aSuivre,
  aTraiter,
  clientsDe,
  compterGroupes,
  correspond,
  duree,
  filtrer,
  GROUPES,
  initiales,
  nombresDe,
  partRestante,
  quand,
  type Filtres,
} from '../client';
import { cas, CAS, jour, NOW, restaurant } from './fixtures';

const maintenant = new Date(NOW);
const tous = Object.keys(CAS).map(cas);
const tenants = tous.map((c) => c.tenant);
const dues = tous.map((c) => c.due).filter((d): d is DueDate => d !== null);
const clients = clientsDe(tenants, dues, [], maintenant);
const un = (nom: string) => clients.find((c) => c.id === nom)!;
const noms = (liste: { id: string }[]) => liste.map((c) => c.id);

describe('l etat de chaque client', () => {
  it.each([
    ['aJour', 'paying', 'paye'],
    ['finitBientot', 'paying', 'bientot'],
    ['impayeOuvert', 'unpaid', 'impaye'],
    ['essaiLoin', 'trial', 'essai'],
    ['essaiFinit', 'trial', 'essai'],
    ['essaiFini', 'closed', 'fini'],
    ['suspendu', 'closed', 'ferme'],
    ['litige', 'closed', 'ferme'],
    ['carteRefusee', 'unpaid', 'impaye'],
    ['resilie', 'closed', 'ferme'],
  ])('%s', (nom, groupe, etat) => {
    expect(un(nom)).toMatchObject({ groupe, etat });
  });

  it('les filtres comptent les memes clients que le chiffre du haut', () => {
    const comptes = countClients(tenants, dues, maintenant);
    expect(comptes).toMatchObject(compterGroupes(clients));
    expect(GROUPES.reduce((s, g) => s + comptes[g], 0)).toBe(tenants.length);
  });

  it('echeances illisibles : a verifier, et aucun geste d argent', () => {
    const [c] = clientsDe([restaurant()], null, [], maintenant);
    expect(c).toMatchObject({ suivi: false, etat: 'inconnu' });
    expect(c.due.action).toBe('none');
    expect(c.illisible).toBe(true);
    expect(canRecordPayment(c.due, c.tenant, c.suivi)).toBe(false);
    // Resilie, echeances lues : rien ne manque, et un paiement peut le reprendre.
    expect(un('resilie')).toMatchObject({ suivi: false, illisible: false });
    expect(canRecordPayment(un('resilie').due, un('resilie').tenant, false)).toBe(true);
    const [suspendu] = clientsDe([cas('suspendu').tenant], null, [], maintenant);
    expect(suspendu.due.action).toBe('lift_suspension');
  });

  it('echeances illisibles : une ancienne suspension, sans date, se leve toujours', () => {
    const ancienne = restaurant({ is_active: false, suspended_at: null });
    const [c] = clientsDe([ancienne], null, [], maintenant);
    expect(mainGesture(c.due, c.tenant, NOW)).toEqual({
      key: 'reactivate',
      gesture: 'lift_suspension',
    });
    // Temoins : un essai fini et un gel ne sont pas des blocages d'ATTABL.
    for (const nom of ['essaiFini', 'impayeFerme']) {
      expect(clientsDe([cas(nom).tenant], null, [], maintenant)[0].due.action).toBe('none');
    }
  });

  it('resilie : un paiement peut le reprendre, sauf par carte', () => {
    expect(un('resilie').due.action).toBe('renew');
    const parCarte = { ...cas('resilie').tenant, stripe_subscription_id: 'sub' };
    expect(clientsDe([parCarte], [], [], maintenant)[0].due.action).toBe('none');
  });

  it('la corbeille n y est pas, et le proprietaire vient du bon compte', () => {
    const compte = (champs: Partial<PlatformUserRow>): PlatformUserRow => ({
      id: 'u',
      email: 'u@resto.example',
      full_name: 'Awa O.',
      postes: ['owner'],
      tenant_id: 'a',
      is_active: true,
      banned_at: null,
      ban_reason: null,
      deleted_at: null,
      ...champs,
    });
    const lus = clientsDe(
      [restaurant(), restaurant({ id: 'b', deleted_at: jour(-1) })],
      [],
      [
        compte({ full_name: 'Parti', deleted_at: jour(-3) }),
        compte({ full_name: 'Caissier', postes: ['cashier'] }),
        compte({}),
      ],
      maintenant,
    );
    expect(noms(lus)).toEqual(['a']);
    expect(lus[0].gerant).toBe('Awa O.');
  });
});

describe('l ordre et ce qui attend', () => {
  it('les dettes, puis ce qui presse, puis les fermes, puis le reste', () => {
    const place = (nom: string) => noms(clients).indexOf(nom);
    expect(place('impayeOuvert')).toBeLessThan(place('finitBientot'));
    expect(place('finitBientot')).toBeLessThan(place('essaiFini'));
    expect(place('essaiFini')).toBeLessThan(place('aJour'));
    expect(place('aJour')).toBeLessThan(place('essaiLoin'));
    expect(noms(clients).at(-1)).toBe('resilie');
  });

  it('a traiter : jamais un client a jour ni un suspendu', () => {
    const urgents = noms(aTraiter(clients));
    expect(urgents).toEqual(expect.arrayContaining(['impayeOuvert', 'essaiFini', 'essaiFinit']));
    for (const calme of ['aJour', 'suspendu', 'essaiLoin', 'resilie']) {
      expect(urgents).not.toContain(calme);
    }
  });

  it('a suivre : un retard, une fin proche, le dernier qui a paye', () => {
    const choisis = clientsDe(
      ['impayeOuvert', 'finitBientot', 'aJour', 'essaiLoin'].map((n) => cas(n).tenant),
      dues,
      [],
      maintenant,
    );
    expect(noms(aSuivre(choisis))).toEqual(['impayeOuvert', 'finitBientot', 'aJour']);
    expect(aSuivre([])).toEqual([]);
  });
});

describe('les nombres du menu et de la cloche', () => {
  const lus = { tenants: true, echeances: true };

  it('une lecture ratee est inconnue, jamais zero, et la cloche la signale', () => {
    const nombres = nombresDe([], { tenants: true, echeances: false }, null);
    expect(nombres).toEqual({ clients: 0, echeances: null, paiements: null });
    expect(alertesDe(nombres)).toEqual(['echeances', 'paiements']);
    expect(nombresDe([], { tenants: false, echeances: false }, 0).clients).toBeNull();
    // Restaurants illisibles : les echeances n'ont plus de client, ce n'est pas un zero.
    expect(nombresDe([], { tenants: false, echeances: true }, 0).echeances).toBeNull();
  });

  it('tout lu : ce qui attend, et rien quand rien n attend', () => {
    expect(alertesDe(nombresDe([], lus, 0))).toEqual([]);
    const nombres = nombresDe(clients, lus, 0);
    expect(nombres.echeances).toBe(aTraiter(clients).length);
    expect(alertesDe(nombres)).toEqual(['echeances']);
  });
});

describe('recherche et filtres', () => {
  const libre: Filtres = { recherche: '', groupe: 'tous', formule: null };
  const [karite, yaounde] = clientsDe(
    [
      restaurant({ id: 'k', name: 'Le Karité', slug: 'karite', city: 'Ouagadougou' }),
      restaurant({ id: 'y', name: 'Paillote', city: 'Yaoundé', subscription_plan: null }),
    ],
    [],
    [],
    maintenant,
  );

  it('sans accent ni majuscule, sur le nom, la ville et l adresse', () => {
    expect(correspond(karite, 'KARITE')).toBe(true);
    expect(correspond(yaounde, ' yaounde ')).toBe(true);
    expect(correspond(yaounde, 'resto')).toBe(true);
    expect(correspond(karite, 'dakar')).toBe(false);
  });

  it('chaque mot tape doit y etre, dans n importe quel ordre', () => {
    const lac = { ...karite, nom: 'Hôtel du Lac', ville: 'Yaoundé' };
    for (const mots of ['hotel lac', 'LAC  hotel', 'lac yaounde', '']) {
      expect(correspond(lac, mots), mots).toBe(true);
    }
    for (const mots of ['zzz', 'paris', 'hotel paris']) {
      expect(correspond(lac, mots), mots).toBe(false);
    }
  });

  it('l etat, la formule et la recherche se cumulent', () => {
    expect(filtrer(clients, libre)).toHaveLength(clients.length);
    expect(noms(filtrer(clients, { ...libre, groupe: 'trial' })).sort()).toEqual([
      'essaiFinit',
      'essaiLoin',
    ]);
    expect(noms(filtrer([karite, yaounde], { ...libre, formule: 'inconnue' }))).toEqual(['y']);
    expect(filtrer([karite, yaounde], { ...libre, formule: 'pro', recherche: 'yaou' })).toEqual([]);
  });
});

describe('ce qui se lit sur une ligne', () => {
  it('la part qui reste ne s invente pas', () => {
    expect(partRestante(un('impayeOuvert'), NOW)).toBe(0);
    expect(partRestante(un('suspendu'), NOW)).toBe(0);
    expect(partRestante(un('essaiFinit'), NOW)).toBe(1);
    expect(partRestante(un('resilie'), NOW)).not.toBeGreaterThan(0);
    const { due } = un('aJour');
    const paye = { ...un('aJour'), due: { ...due, paidMonths: 1 } };
    expect(partRestante(paye, NOW)).toBe(65);
    // Duree payee inconnue : pas de barre plutot qu'une barre fausse.
    expect(partRestante({ ...paye, due: { ...due, paidMonths: null } }, NOW)).toBeNull();
  });

  it('au-dela de deux mois, on compte en mois', () => {
    expect(duree(59)).toEqual({ unite: 'jours', nombre: 59 });
    expect(duree(91)).toEqual({ unite: 'mois', nombre: 3 });
  });

  it.each([
    ['Le Petit Dakar', 'PD'],
    ['Chez Awa', 'CA'],
    ["L'Étoile du Sud", 'ÉS'],
    ['Le', 'L'],
    ['', ''],
  ])('initiales de "%s"', (nom, attendu) => {
    expect(initiales(nom)).toBe(attendu);
  });

  it('heure du jour, hier, puis la date', () => {
    expect(quand('2026-12-30T01:00:00Z', NOW)).toBe('heure');
    expect(quand('2026-12-29T23:59:00Z', NOW)).toBe('hier');
    expect(quand('2026-12-28T23:59:00Z', NOW)).toBe('date');
  });
});
