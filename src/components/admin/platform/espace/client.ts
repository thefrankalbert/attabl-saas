// Un client de la console : son restaurant, son echeance, son etat et son geste.
// Aucune regle d'argent ni d'echeance ici : elles viennent de lib/billing/due-dates
// et de platform-dashboard.service, pour que la liste et les chiffres se rejoignent.
import { dueDateOf, type DueAction, type DueDate } from '@/lib/billing/due-dates';
import { countClients, lateMoney, moneyWithin30Days } from '@/services/platform-dashboard.service';
import type { PlatformTenantRow, PlatformUserRow } from '@/types/platform-admin.types';
import { isUrgent, remainingBlock } from '../due-dates/presentation';
import type { VueId } from './contexte';

export type Etat = 'paye' | 'bientot' | 'essai' | 'impaye' | 'fini' | 'ferme' | 'inconnu';
export type Groupe = 'paying' | 'trial' | 'unpaid' | 'closed' | 'unknown';
export const GROUPES: Groupe[] = ['paying', 'trial', 'unpaid', 'closed', 'unknown'];

export interface Client {
  id: string;
  nom: string;
  ville: string | null;
  /** Nom du proprietaire du restaurant. */
  gerant: string | null;
  tenant: PlatformTenantRow;
  due: DueDate;
  /** Faux : aucune echeance lue pour lui. Son dernier paiement n'est donc pas connu ici. */
  suivi: boolean;
  /** La lecture des echeances a rate : ce qu'il doit est inconnu, jamais "rien". */
  illisible: boolean;
  groupe: Groupe;
  etat: Etat;
}

/**
 * L'echeance que la lecture ne rend pas, sans rien inventer : restaurant resilie ou en
 * pause (`lues`), ou echeances illisibles. Illisibles : aucun paiement propose
 * (canRecordPayment), mais un blocage se leve toujours.
 */
function dueSansSuivi(
  tenant: PlatformTenantRow,
  email: string | null,
  lues: boolean,
  now: Date,
): DueDate {
  // "Bloque ou non" ne depend que du restaurant : la regle du service, ancienne
  // suspension sans date comprise. `null` : resilie ou en pause.
  const seul = dueDateOf(
    { ...tenant, billing_interval: null },
    {
      lastPayment: null,
      declaredPayment: false,
      keptOpen: null,
      contact: { email, phone: null },
      lastReminderAt: null,
    },
    now.getTime(),
  );
  const suspended = seul?.suspended ?? tenant.suspended_at !== null;
  const parCarte = tenant.stripe_subscription_id !== null;
  let action: DueAction = lues && !parCarte ? 'renew' : 'none';
  if (suspended) action = 'lift_suspension';
  return {
    id: tenant.id,
    name: tenant.name,
    slug: tenant.slug,
    plan: tenant.subscription_plan,
    currency: tenant.currency,
    state: 'unknown',
    urgency: null,
    endsAt: tenant.subscription_current_period_end,
    daysLeft: null,
    paidMonths: null,
    lastPayment: null,
    expectedMethod: null,
    freezeReason: seul
      ? remainingBlock(seul)
      : (tenant.freeze_reason ?? tenant.subscription_status),
    autoRenews: parCarte,
    onTrial: false,
    suspended,
    closed: !tenant.is_active,
    action,
    contact: { email, phone: null },
    lastReminderAt: null,
  };
}

function etatDe(due: DueDate, groupe: Groupe): Etat {
  if (groupe === 'closed') return due.onTrial && !due.suspended ? 'fini' : 'ferme';
  if (groupe === 'unpaid') return 'impaye';
  if (groupe === 'trial') return 'essai';
  if (groupe === 'unknown') return 'inconnu';
  return due.urgency === 'red' || due.urgency === 'orange' ? 'bientot' : 'paye';
}

/** Les memes restaurants que le chiffre "En retard" : ceux qui doivent de l'argent. */
export const doitPayer = (due: DueDate) => lateMoney([due]).restaurants === 1;
/** Les memes restaurants que le chiffre "Attendu sous 30 jours". */
export const vaPayer = (due: DueDate, now: Date) => moneyWithin30Days([due], now).restaurants === 1;

/** Ce qui presse d'abord : une dette, puis une fin proche, puis un essai fini. */
function rang({ due, suivi }: Client): number {
  if (!suivi) return 5;
  if (doitPayer(due)) return 0;
  if (due.closed) return 2;
  if (isUrgent(due)) return 1;
  // Rien ne presse : ceux qui paient, puis ceux en essai.
  return due.onTrial ? 4 : 3;
}

/**
 * Les clients hors corbeille, le plus pressant d'abord. `dues` garde l'ordre de la
 * lecture (compareDueDates) a rang egal.
 */
export function clientsDe(
  tenants: PlatformTenantRow[],
  /** `null` : la lecture a rate. */
  dues: DueDate[] | null,
  users: PlatformUserRow[],
  now: Date,
): Client[] {
  const parId = new Map(dues?.map((d, i) => [d.id, { due: d, i }]));
  const proprios = new Map(
    users
      .filter((u) => !u.deleted_at && u.postes?.includes('owner'))
      .map((u) => [u.tenant_id, u] as const),
  );
  const ordre = (c: Client) => parId.get(c.id)?.i ?? parId.size;
  return tenants
    .filter((tenant) => !tenant.deleted_at)
    .map((tenant): Client => {
      const suivi = parId.get(tenant.id)?.due;
      const proprio = proprios.get(tenant.id);
      const due = suivi ?? dueSansSuivi(tenant, proprio?.email ?? null, dues !== null, now);
      // Le compte du service fait foi : un seul restaurant, donc un seul groupe a 1.
      const compte = countClients([tenant], suivi ? [suivi] : [], now);
      const groupe = GROUPES.find((g) => compte[g] === 1) ?? 'unknown';
      return {
        id: tenant.id,
        nom: tenant.name,
        ville: tenant.city?.trim() || null,
        gerant: proprio?.full_name?.trim() || null,
        tenant,
        due,
        suivi: suivi !== undefined,
        illisible: dues === null,
        groupe,
        etat: etatDe(due, groupe),
      };
    })
    .sort((a, b) => rang(a) - rang(b) || ordre(a) - ordre(b));
}

export const aTraiter = (clients: Client[]) => clients.filter((c) => c.suivi && isUrgent(c.due));

/** La couleur de la raison d'un client, la meme partout. */
export function tonDe({ etat, due }: Client): string {
  if (etat === 'impaye') return 'text-status-error';
  const presse = isUrgent(due) || etat === 'bientot' || etat === 'inconnu';
  return presse && !due.closed && !due.suspended ? 'text-status-warning' : 'text-app-text-muted';
}

/** Les nombres du menu et de la cloche. `null` : lecture ratee, donc inconnu et jamais zero. */
export type Nombres = Partial<Record<VueId, number | null>>;

export const nombresDe = (
  clients: Client[],
  lus: { tenants: boolean; echeances: boolean },
  paiements: number | null,
): Nombres => ({
  clients: lus.tenants ? clients.length : null,
  echeances: lus.tenants && lus.echeances ? aTraiter(clients).length : null,
  paiements,
});

/** Ce que la cloche annonce : ce qui attend, et ce qu'on n'a pas pu lire. */
export const alertesDe = (nombres: Nombres) =>
  (['echeances', 'paiements'] as const).filter((v) => nombres[v] !== 0);

/**
 * "A suivre" : le premier en retard, le prochain a finir et le dernier qui a paye,
 * puis ce qui reste a traiter s'il manque une ligne.
 */
export function aSuivre(clients: Client[]): Client[] {
  const urgents = aTraiter(clients);
  const payeurs = clients
    .filter((c) => c.etat === 'paye' && c.due.lastPayment)
    .sort((a, b) => dernierPaiement(b) - dernierPaiement(a));
  const choisis = [
    urgents.find((c) => doitPayer(c.due)),
    urgents.find((c) => !c.due.closed && !doitPayer(c.due)),
    payeurs[0],
    ...urgents,
  ].filter((c): c is Client => c !== undefined);
  return [...new Set(choisis)].slice(0, 3);
}

const dernierPaiement = (c: Client) => (c.due.lastPayment ? Date.parse(c.due.lastPayment.date) : 0);

const DAY_MS = 86_400_000;

/** Debut connu de la periode en cours : dernier paiement dont la duree est ecrite, ou arrivee. */
function debutDe({ due, tenant }: Client): number | null {
  if (!due.endsAt) return null;
  if (due.onTrial) return Date.parse(tenant.created_at);
  if (!due.paidMonths) return null;
  const debut = new Date(due.endsAt);
  const jour = debut.getUTCDate();
  debut.setUTCDate(1);
  debut.setUTCMonth(debut.getUTCMonth() - due.paidMonths);
  const dernier = new Date(
    Date.UTC(debut.getUTCFullYear(), debut.getUTCMonth() + 1, 0),
  ).getUTCDate();
  debut.setUTCDate(Math.min(jour, dernier));
  return debut.getTime();
}

/** Part de la periode qui reste, de 0 a 100. Ferme : rien. `null` : on ne sait pas, pas de barre. */
export function partRestante(client: Client, now: number): number | null {
  const { closed, endsAt } = client.due;
  if (closed) return 0;
  if (!client.suivi || !endsAt) return null;
  const fin = Date.parse(endsAt);
  if (fin <= now) return 0;
  const debut = debutDe(client);
  if (debut === null || debut >= fin) return null;
  return Math.max(1, Math.min(100, Math.round(((fin - now) / (fin - debut)) * 100)));
}

/** Au-dela de deux mois, les jours ne se lisent plus. */
export function duree(jours: number): { unite: 'jours' | 'mois'; nombre: number } {
  return jours >= 60
    ? { unite: 'mois', nombre: Math.round(jours / 30.4) }
    : { unite: 'jours', nombre: jours };
}

const sansAccent = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** Chaque mot tape, dans n'importe quel ordre : nom, ville ou adresse du menu, sans accents ni majuscules. */
export function correspond(client: Client, recherche: string): boolean {
  const ou = sansAccent([client.nom, client.ville, client.tenant.slug].join(' '));
  return sansAccent(recherche)
    .split(/\s+/)
    .every((mot) => ou.includes(mot));
}

export interface Filtres {
  recherche: string;
  groupe: Groupe | 'tous';
  /** Cle de formule, `inconnue` sans formule, `null` pour toutes. */
  formule: string | null;
}

export const formuleDe = (client: Client) => client.tenant.subscription_plan ?? 'inconnue';

export function filtrer(clients: Client[], { recherche, groupe, formule }: Filtres): Client[] {
  return clients.filter(
    (c) =>
      (groupe === 'tous' || c.groupe === groupe) &&
      (formule === null || formuleDe(c) === formule) &&
      correspond(c, recherche),
  );
}

export const compterGroupes = (clients: Client[]) =>
  Object.fromEntries(
    GROUPES.map((g) => [g, clients.filter((c) => c.groupe === g).length]),
  ) as Record<Groupe, number>;

const PETITS = /^(le|la|les|du|de|des|the)$/i;
/** "Le Petit Dakar" : PD. Les petits mots ne comptent pas, sauf s'il ne reste rien. */
export function initiales(nom: string): string {
  const mots = nom.split(/[\s'-]+/).filter(Boolean);
  const utiles = mots.filter((m) => !PETITS.test(m) && m.length > 1);
  return (utiles.length > 0 ? utiles : mots)
    .slice(0, 2)
    .map((m) => [...m][0])
    .join('')
    .toUpperCase();
}

/** Mouvement du jour : l'heure ; la veille : "hier" ; avant : la date. Jours UTC. */
export function quand(iso: string, now: number): 'heure' | 'hier' | 'date' {
  const ecart = Math.floor(now / DAY_MS) - Math.floor(Date.parse(iso) / DAY_MS);
  if (ecart <= 0) return 'heure';
  return ecart === 1 ? 'hier' : 'date';
}
