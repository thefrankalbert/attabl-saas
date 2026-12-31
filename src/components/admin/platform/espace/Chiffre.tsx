import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { cn } from '@/lib/utils';
import type { Amounts } from '@/services/platform-dashboard.service';
import { sommesDe } from './montants';
import { Carte, Illisible, Montant, PETIT } from './morceaux';

const UNITE = 'ml-1.5 text-xs font-normal tracking-normal text-app-text-muted max-md:text-[13px]';

/** Une somme en grand, les autres devises a cote : elles ne s'additionnent pas. */
export function GrandeSomme({
  amounts,
  unite = UNITE,
}: {
  amounts: Amounts;
  /** Style de la devise. */
  unite?: string;
}) {
  const [premiere, ...autres] = sommesDe(amounts);
  return (
    <>
      <Montant {...premiere} serre className={unite} />
      {autres.map((s) => (
        <span
          key={s.devise}
          className="ml-2 whitespace-nowrap text-sm font-medium tracking-normal text-app-text-secondary"
        >
          + <Montant {...s} className="ml-0.5" />
        </span>
      ))}
    </>
  );
}

/** Une carte de chiffre. `echec` : la lecture a rate, aucun chiffre n'est montre. */
export function Chiffre({
  titre,
  valeur,
  unite,
  echec,
  children,
  filigrane,
  fond,
}: {
  titre: React.ReactNode;
  valeur: React.ReactNode;
  unite?: string;
  /** Ce qui n'a pas pu etre lu, en mots. */
  echec?: string;
  children?: React.ReactNode;
  /** Grande icone en filigrane, dans l'angle. */
  filigrane?: IconSvgElement;
  /** Visuel pose au fond de la carte. */
  fond?: React.ReactNode;
}) {
  return (
    <Carte className="flex min-h-[120px] flex-col gap-2 p-3.5 sm:p-[17px]">
      {filigrane && (
        <HugeiconsIcon
          icon={filigrane}
          strokeWidth={1.2}
          aria-hidden
          className="pointer-events-none absolute -bottom-5 -right-3 size-24 text-foreground/[0.09] [mask-image:linear-gradient(to_bottom_right,black,transparent_75%)] dark:text-foreground/[0.07] max-sm:hidden"
        />
      )}
      {!echec && fond}
      <h2 className="relative flex h-6 items-center gap-2 whitespace-nowrap text-[13px] text-app-text-secondary">
        {titre}
      </h2>
      {echec ? (
        <Illisible quoi={echec} />
      ) : (
        <div className="relative min-w-0">
          <p className="text-[22px] font-semibold leading-7 tracking-tight tabular-nums sm:text-[26px] sm:leading-8">
            {valeur}
            {unite && <span className={UNITE}>{unite}</span>}
          </p>
          <div
            className={cn(
              'mt-1 flex min-h-5 flex-wrap items-center gap-x-1 text-app-text-muted',
              PETIT,
            )}
          >
            {children}
          </div>
        </div>
      )}
    </Carte>
  );
}
