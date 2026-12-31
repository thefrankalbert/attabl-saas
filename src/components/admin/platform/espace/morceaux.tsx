'use client';

import { useTranslations } from 'next-intl';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { getCurrencyConfig, formatAmount } from '@/lib/utils/currency';
import { cn } from '@/lib/utils';
import { initiales, type Etat } from './client';
import { useEspace } from './contexte';

/**
 * Un seul bleu pour le menu actif, la courbe et le geste principal. A poser sur la
 * coquille ET sur le menu du telephone, qui s'ouvre hors d'elle.
 */
export const BLEU = '[--bleu:oklch(0.488_0.243_264.376)]';

/** Surface de carte : un cran au-dessus du fond, filet fin, leger reflet en haut. */
export function Carte({ className, ...props }: React.ComponentProps<'section'>) {
  return (
    <section
      className={cn(
        'relative overflow-hidden rounded-xl border border-foreground/[0.09] bg-app-card shadow-[0_1px_2px_0_rgb(16_24_40/0.05),0_4px_12px_-4px_rgb(16_24_40/0.07)] dark:border-foreground/[0.07] dark:bg-transparent dark:bg-linear-to-b dark:from-foreground/[0.04] dark:to-transparent dark:shadow-[inset_0_1px_0_0_rgb(255_255_255/0.06)]',
        className,
      )}
      {...props}
    />
  );
}

export function TitreCarte({
  children,
  aside,
}: {
  children: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <header className="flex min-h-11 shrink-0 items-center justify-between gap-3 px-4">
      <h2 className="text-[13px] font-medium text-app-text-secondary max-md:text-sm">{children}</h2>
      {aside}
    </header>
  );
}

export function Initiales({ nom, className }: { nom: string; className?: string }) {
  return (
    <Avatar className={cn('size-8 rounded-lg', className)} aria-hidden>
      <AvatarFallback className="rounded-lg border border-foreground/10 bg-gradient-to-br from-foreground/[0.1] to-foreground/[0.03] text-xs font-semibold tracking-wide text-app-text dark:from-foreground/[0.14] max-md:text-[13px]">
        {initiales(nom)}
      </AvatarFallback>
    </Avatar>
  );
}

const PETITE = 'size-6 rounded-md [&_span]:rounded-md [&_span]:text-[10px]';

/** Petite pile d'initiales dans une carte de chiffre. */
export function Pile({ noms }: { noms: string[] }) {
  if (noms.length === 0) return null;
  const montres = noms.length > 2 ? noms.slice(0, 1) : noms;
  const plus = noms.length - montres.length;
  return (
    <span className="ml-auto flex items-center gap-1 max-sm:hidden" aria-hidden>
      {montres.map((n, i) => (
        <Initiales key={`${n}-${i}`} nom={n} className={PETITE} />
      ))}
      {plus > 0 && (
        <span className="flex h-6 min-w-6 items-center justify-center rounded-md border border-foreground/10 bg-app-elevated px-1 text-[10px] font-medium text-app-text-secondary">
          +{plus}
        </span>
      )}
    </span>
  );
}

const ETATS: Record<Etat, 'success' | 'secondary' | 'muted' | 'warning' | 'destructive'> = {
  paye: 'success',
  bientot: 'warning',
  essai: 'secondary',
  impaye: 'destructive',
  fini: 'muted',
  ferme: 'muted',
  inconnu: 'warning',
};

export function EtatBadge({ etat }: { etat: Etat }) {
  const t = useTranslations('admin.platform.espace.etats');
  return (
    <Badge
      variant={ETATS[etat]}
      className="shrink-0 gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium max-md:px-1.5 max-md:text-[13px]"
    >
      <span className="size-1.5 rounded-full bg-current max-md:hidden" />
      {t(etat)}
    </Badge>
  );
}

/** La periode, d'un trait : ce qui reste. Pleine = tranquille, vide = a traiter. */
export function Periode({ restant, className }: { restant: number | null; className?: string }) {
  if (restant === null) return null;
  return (
    <div
      className={cn('relative h-1.5 w-full rounded-full bg-foreground/[0.08]', className)}
      aria-hidden
    >
      <div
        className={cn(
          'h-full rounded-full',
          restant <= 25 ? 'bg-status-warning' : 'bg-app-text/70',
        )}
        style={{ width: `${restant}%` }}
      />
      {restant > 0 && restant < 100 && (
        <span
          className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-app-card bg-app-text"
          style={{ left: `${Math.max(restant, 3)}%` }}
        />
      )}
    </div>
  );
}

/** Une somme en unites mineures, la devise en petit. */
export function Montant({
  montant,
  devise,
  serre = false,
  className = 'ml-1 text-xs font-normal tracking-normal text-app-text-muted max-md:text-[13px]',
}: {
  montant: number;
  devise: string;
  /** Chiffre en grand : l'espace fine separe assez les milliers. */
  serre?: boolean;
  /** Style de la devise ; vide, elle suit le montant comme un mot. */
  className?: string;
}) {
  const { decimals, symbol } = getCurrencyConfig(devise);
  const nombre = formatAmount(montant / 10 ** decimals, devise);
  return (
    <>
      {serre ? nombre : nombre.replaceAll('\u202f', '\u00a0')}
      {className === '' && '\u00a0'}
      <span className={className}>{symbol}</span>
    </>
  );
}

/** Une lecture ratee n'est jamais un zero : on le dit, et on propose de relire. */
export function Illisible({ quoi, className }: { quoi: string; className?: string }) {
  const t = useTranslations('admin.platform.espace');
  const { relire, pending } = useEspace();
  return (
    <div
      role="alert"
      className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px]', className)}
    >
      <span className="font-medium text-status-error">{quoi}</span>
      <Button
        variant="ghost"
        size="sm"
        disabled={pending}
        onClick={relire}
        className={cn(DISCRET, 'h-8 px-2.5 text-xs max-md:h-11 max-md:text-[13px]')}
      >
        {t('reessayer')}
      </Button>
    </div>
  );
}

/** Le seul accent de l'ecran : le geste principal, y compris dans une fenetre, hors de la coquille. */
export const ACCENT = `${BLEU} border border-foreground/10 !bg-(--bleu) !text-white font-medium shadow-[inset_0_1px_0_0_rgb(255_255_255/0.18)] hover:brightness-90`;
export const DISCRET =
  'border border-foreground/[0.13] bg-gradient-to-b from-app-card to-foreground/[0.03] text-app-text shadow-[0_1px_2px_0_rgb(16_24_40/0.06)] hover:bg-foreground/[0.05] dark:from-transparent dark:to-transparent dark:border-foreground/[0.09] dark:bg-foreground/[0.04] dark:shadow-[inset_0_1px_0_0_rgb(255_255_255/0.05)] dark:hover:bg-foreground/[0.08]';
/** Texte secondaire : 12 px a l'ordinateur, 13 px au telephone. */
export const PETIT = 'text-xs max-md:text-[13px]';
export const FILET = 'border-foreground/[0.08] dark:border-foreground/[0.06]';
/** Champ creuse : recherche du menu et de la liste. */
export const CREUX =
  'border border-foreground/10 bg-foreground/[0.03] shadow-[inset_0_1px_2px_0_rgb(0_0_0/0.06)] dark:border-foreground/[0.07] dark:bg-black/25 dark:shadow-[inset_0_1px_2px_0_rgb(0_0_0/0.3)]';
/** La croix du composant partage fait 16 px : 44 px, reglee d'ici sans le modifier. */
export const CROIX =
  '[&>button:last-child]:top-0.5 [&>button:last-child]:right-0.5 [&>button:last-child]:flex [&>button:last-child]:size-11 [&>button:last-child]:items-center [&>button:last-child]:justify-center';
/** Une fenetre de la console : croix, champs et listes de 44 px au telephone, titre loin de la croix. */
export const FENETRE = `${CROIX} max-h-[90dvh] overflow-y-auto max-sm:pb-[calc(env(safe-area-inset-bottom)+1.5rem)] [&_h2]:px-8 [&_h2]:leading-snug sm:[&_h2]:pl-0 max-lg:[&_input]:h-11 max-lg:[&_button[role=combobox]]:h-11`;
/** Les choix d'une liste ouverte : elle s'affiche hors de la fenetre. */
export const CHOIX = 'max-lg:[&_[role=option]]:min-h-11';
