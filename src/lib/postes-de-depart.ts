import type { StaffPoste } from '@/types/permission.types';
import type { EstablishmentDetails } from '@/lib/validations/establishment-details.schema';
import type { OnboardingEstablishmentType, TeamSize } from '@/lib/establishment-types';

type Row = Readonly<Record<'3-7' | '8+', readonly StaffPoste[]>>;

// Restaurant de 3 a 7 personnes : la salle, la cuisine et la caisse. Le
// gerant, c'est le proprietaire lui-meme a cette taille (defaut 14 du 18/12).
const SALLE: Row = {
  '3-7': ['waiter', 'cook', 'cashier'],
  '8+': ['waiter', 'cook', 'cashier', 'bartender', 'chef', 'manager'],
};

/**
 * Postes proposes en premier dans l'ecran Equipe, par type et taille.
 * L'ordre est celui du recrutement : le premier poste donnable est coche par
 * defaut dans une nouvelle invitation. Ne donne aucun droit.
 */
const TABLE = {
  restaurant: SALLE,
  other: SALLE,
  street: { '3-7': ['waiter', 'cook'], '8+': ['waiter', 'cook', 'cashier', 'manager'] },
  cafe: { '3-7': ['waiter', 'cook'], '8+': ['waiter', 'cook', 'cashier', 'manager'] },
  bar: {
    '3-7': ['bartender', 'waiter'],
    '8+': ['waiter', 'bartender', 'cashier', 'cook', 'chef', 'manager'],
  },
  fastfood: { '3-7': ['crew'], '8+': ['crew', 'manager'] },
  bakery: { '3-7': ['sales', 'production'], '8+': ['sales', 'production', 'manager'] },
  hotel: {
    '3-7': ['reception', 'waiter', 'cook'],
    '8+': ['reception', 'waiter', 'cook', 'cashier', 'bartender', 'chef', 'manager'],
  },
  dark_kitchen: { '3-7': ['cook'], '8+': ['cook', 'chef', 'manager'] },
} as const satisfies Record<OnboardingEstablishmentType, Row>;

const HOTEL_SANS_RESTAURANT: readonly StaffPoste[] = ['reception', 'manager'];

export function postesDeDepart(
  type: string | null | undefined,
  taille: TeamSize | null | undefined,
  details: EstablishmentDetails,
): StaffPoste[] {
  if (!taille || taille === '1-2') return [];
  // Le type vient d'une chaine libre (Reglages, base) : "constructor" ou
  // "__proto__" ne doivent jamais retomber sur le prototype de l'objet.
  if (!Object.hasOwn(TABLE, type ?? '')) return [];
  const postes: readonly StaffPoste[] = TABLE[type as OnboardingEstablishmentType][taille];
  if (type === 'hotel' && details.hasRestaurant === false) {
    return postes.filter((p) => HOTEL_SANS_RESTAURANT.includes(p));
  }
  return [...postes];
}

/** Le proprietaire gere seul : pas d'etape "equipe", carte "vous gerez seul". */
export function estEquipeSolo(taille: TeamSize | null | undefined): boolean {
  return taille === '1-2';
}

/**
 * Poste coche par defaut dans une nouvelle invitation : le premier poste de
 * depart que l'acteur peut donner ; a defaut le serveur s'il est donnable ;
 * a defaut le premier poste donnable ; sinon aucun.
 */
export function posteParDefaut(
  suggested: readonly StaffPoste[],
  grantable: readonly StaffPoste[],
): StaffPoste[] {
  const first = suggested.find((p) => grantable.includes(p));
  if (first) return [first];
  if (grantable.includes('waiter')) return ['waiter'];
  return grantable.length > 0 ? [grantable[0]] : [];
}
