import {
  AlertCircleIcon,
  Cancel01Icon,
  Cash01Icon,
  ChartLineData01Icon,
  CheckmarkCircle02Icon,
  ChefHatIcon,
  Happy01Icon,
  HelpCircleIcon,
  InformationCircleIcon,
  Money01Icon,
  NeutralIcon,
  Package01Icon,
  PrinterIcon,
  PuzzleIcon,
  QrCode01Icon,
  Rocket01Icon,
  Sad01Icon,
  Sad02Icon,
  Settings02Icon,
  ShoppingCart01Icon,
  SmileIcon,
  SparklesIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  UserGroupIcon,
  WifiDisconnected01Icon,
} from '@hugeicons/core-free-icons';
import type { IconSvgElement } from '@hugeicons/react';
import type {
  AvisPrix,
  Continuer,
  ExperienceFormValues,
  Fonction,
  Frein,
  Gravite,
  Importance,
} from '@/lib/validations/beta-feedback.schema';

/**
 * Habillage d'une carte du formulaire. Chaque etape, l'onglet idee et le remerciement
 * sont des cartes distinctes, empilees (voir BetaFeedbackTabs) : la carte visible
 * epouse son contenu, les cartes cachees reservent la hauteur dessous.
 */
export const BETA_CARD =
  'rounded-xl border border-trait bg-white p-4 shadow-[0_30px_60px_-40px_rgba(9,9,11,0.18)] sm:p-6 dark:bg-zinc-950';

/** Une icone par niveau de note, du plus decu au plus enthousiaste (index = note - 1). */
export const NOTE_ICONS: IconSvgElement[] = [
  Sad02Icon,
  Sad01Icon,
  NeutralIcon,
  SmileIcon,
  Happy01Icon,
];

export const FONCTION_ICONS: Record<Fonction, IconSvgElement> = {
  menu_qr: QrCode01Icon,
  commandes: ShoppingCart01Icon,
  caisse: Cash01Icon,
  cuisine: ChefHatIcon,
  stock: Package01Icon,
  rapports: ChartLineData01Icon,
  equipe: UserGroupIcon,
  reglages: Settings02Icon,
};

export const IMPORTANCE_ICONS: Record<Importance, IconSvgElement> = {
  indispensable: Rocket01Icon,
  utile: ThumbsUpIcon,
  bonus: SparklesIcon,
};

export const CONTINUER_ICONS: Record<Continuer, IconSvgElement> = {
  oui: ThumbsUpIcon,
  peut_etre: HelpCircleIcon,
  non: ThumbsDownIcon,
};

export const FREIN_ICONS: Record<Frein, IconSvgElement> = {
  prix: Money01Icon,
  complique: PuzzleIcon,
  manque: SparklesIcon,
  internet: WifiDisconnected01Icon,
  materiel: PrinterIcon,
};

export const AVIS_PRIX_ICONS: Record<AvisPrix, IconSvgElement> = {
  correct: CheckmarkCircle02Icon,
  un_peu_cher: AlertCircleIcon,
  trop_cher: Cancel01Icon,
};

/** "Avez-vous ete bloque ?" : `non` correspond a une gravite absente. */
export const BLOCAGES = ['non', 'mineur', 'genant', 'bloquant'] as const;
export type Blocage = (typeof BLOCAGES)[number];

export const BLOCAGE_ICONS: Record<Blocage, IconSvgElement> = {
  non: CheckmarkCircle02Icon,
  mineur: InformationCircleIcon,
  genant: AlertCircleIcon,
  bloquant: Cancel01Icon,
};

export function blocageFromGravite(gravite: Gravite | undefined): Blocage {
  return gravite ?? 'non';
}

export function graviteFromBlocage(blocage: Blocage): Gravite | undefined {
  return blocage === 'non' ? undefined : blocage;
}

/** Les sept ecrans du parcours "Mon experience", dans l'ordre. */
export const EXPERIENCE_STEPS = [
  'note',
  'fonctions',
  'plait',
  'coince',
  'avenir',
  'prix',
  'vous',
] as const;
export type ExperienceStep = (typeof EXPERIENCE_STEPS)[number];

/** Champs de formulaire portes par chaque ecran (pour revenir a l'ecran d'une erreur). */
const STEP_FIELDS: Record<ExperienceStep, readonly string[]> = {
  note: ['noteGlobale'],
  fonctions: ['fonctionsTestees'],
  plait: ['ceQuiPlait'],
  coince: ['ceQuiCoince', 'gravite', 'ecran'],
  avenir: ['continuer', 'frein'],
  prix: ['avisPrix'],
  vous: ['prenom', 'appareil', 'typeCommerce', 'recontact', 'whatsapp'],
};

/** Index du premier ecran dont un champ est en erreur, -1 si aucun. */
export function firstStepWithError(errors: object): number {
  return EXPERIENCE_STEPS.findIndex((s) => STEP_FIELDS[s].some((f) => f in errors));
}

/** Les questions facultatives laissent passer ; note, avenir, prix et identite sont obligatoires. */
export function canContinue(step: ExperienceStep, v: Partial<ExperienceFormValues>): boolean {
  switch (step) {
    case 'note':
      return typeof v.noteGlobale === 'number';
    case 'avenir':
      return v.continuer !== undefined;
    case 'prix':
      return v.avisPrix !== undefined;
    case 'vous':
      return (
        (v.prenom ?? '').trim().length > 0 &&
        v.appareil !== undefined &&
        v.typeCommerce !== undefined
      );
    default:
      return true;
  }
}

/** Ce que l'ecran de remerciement rappelle a la personne. */
export type BetaRecap =
  | { kind: 'experience'; prenom: string; note: number; fonctions: Fonction[] }
  | { kind: 'fonctionnalite'; prenom: string; titre: string };
