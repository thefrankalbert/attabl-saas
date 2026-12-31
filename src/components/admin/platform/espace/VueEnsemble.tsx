'use client';

import { ArrowRight01Icon, InformationCircleIcon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { PlatformDashboard } from '@/services/platform-dashboard.service';
import { ATraiter } from './ATraiter';
import { Chiffres } from './Chiffres';
import type { Client } from './client';
import { useEspace } from './contexte';
import { Courbe } from './Courbe';
import { Carte, FILET, Illisible, Initiales, PETIT, TitreCarte } from './morceaux';
import { ListeMouvements } from './Mouvements';
import { useMots } from './use-mots';

const MOUVEMENTS_MONTRES = 4;
const ARRIVES_MONTRES = 3;

/** Le premier ecran de la console. */
export function VueEnsemble({
  chiffres,
  clients,
  tenantsLus,
  echeancesLues,
}: {
  chiffres: PlatformDashboard;
  clients: Client[];
  tenantsLus: boolean;
  echeancesLues: boolean;
}) {
  // Rien a dessiner : la ligne de la courbe se resserre au lieu de laisser deux cartes vides.
  const rien = !chiffres.collected && !echeancesLues;
  return (
    <div
      className={cn(
        'grid gap-3 p-4 md:gap-4 md:p-5 xl:grid-cols-12',
        !rien && 'xl:min-h-full xl:grid-rows-[auto_minmax(300px,1fr)_auto_auto]',
      )}
    >
      <Chiffres chiffres={chiffres} clients={clients} />
      <Courbe mois={chiffres.collected} />
      <ATraiter clients={clients} lus={echeancesLues} />
      <DerniersMouvements mouvements={chiffres.movements} clients={clients} />
      <NouveauxArrives
        clients={clients}
        lus={tenantsLus}
        arrives={chiffres.clients?.arrivedThisMonth}
      />
      <Limites />
    </div>
  );
}

function Vide({ children }: { children: React.ReactNode }) {
  return <p className={cn('px-4 pb-4 text-app-text-muted', PETIT)}>{children}</p>;
}

function DerniersMouvements({
  mouvements,
  clients,
}: {
  mouvements: PlatformDashboard['movements'];
  clients: Client[];
}) {
  const { t } = useMots();
  const { aller } = useEspace();
  return (
    <Carte className="max-xl:order-4 xl:col-span-7">
      <TitreCarte
        aside={
          !!mouvements?.length && (
            <Button
              variant="link"
              onClick={() => aller('paiements')}
              className="h-auto gap-1 p-0 text-xs font-normal text-app-text-muted max-md:h-11 max-md:text-[13px]"
            >
              {t('toutVoir')} <HugeiconsIcon icon={ArrowRight01Icon} className="size-3.5" />
            </Button>
          )
        }
      >
        {t('mouvements.titre')}
      </TitreCarte>
      {!mouvements && <Illisible quoi={t('illisible.mouvements')} className="px-4 pb-4" />}
      {mouvements?.length === 0 && <Vide>{t('mouvements.vide')}</Vide>}
      {!!mouvements?.length && (
        <ListeMouvements
          mouvements={mouvements.slice(0, MOUVEMENTS_MONTRES)}
          connus={new Set(clients.map((c) => c.id))}
        />
      )}
    </Carte>
  );
}

function NouveauxArrives({
  clients,
  lus,
  arrives,
}: {
  clients: Client[];
  lus: boolean;
  arrives: number | undefined;
}) {
  const { t, day, mois } = useMots();
  const { now, ouvrirFiche } = useEspace();
  const derniers = [...clients]
    .sort((a, b) => Date.parse(b.tenant.created_at) - Date.parse(a.tenant.created_at))
    .slice(0, ARRIVES_MONTRES);
  const ceMois = new Date(now).toISOString().slice(0, 7);
  return (
    <Carte className="max-xl:order-5 xl:col-span-5">
      <TitreCarte
        aside={
          arrives !== undefined && (
            <span className={cn('font-mono text-app-text-muted', PETIT)}>
              {t('arrives.nombre', { nombre: arrives, mois: mois(ceMois, 'long') })}
            </span>
          )
        }
      >
        {t('arrives.titre')}
      </TitreCarte>
      {!lus && <Illisible quoi={t('illisible.clients')} className="px-4 pb-4" />}
      {lus && derniers.length === 0 && <Vide>{t('arrives.vide')}</Vide>}
      {derniers.length > 0 && (
        <ul className="px-4 pb-2">
          {derniers.map((c) => (
            <li key={c.id} className={cn('h-12 border-t', FILET)}>
              <Button
                variant="ghost"
                onClick={() => ouvrirFiche(c.id)}
                className="h-full w-full justify-start gap-3 rounded-none p-0 text-left hover:bg-transparent"
              >
                <Initiales
                  nom={c.nom}
                  className="size-7 [&_span]:text-[10px] max-md:[&_span]:text-[13px]"
                />
                <span className="min-w-0 flex-1">
                  <span
                    className="block truncate text-[13px] font-medium leading-[1.45] text-app-text max-md:text-[15px]"
                    title={c.nom}
                    data-troncature-voulue=""
                  >
                    {c.nom}
                  </span>
                  <span className={cn('block truncate font-normal text-app-text-muted', PETIT)}>
                    {c.ville ?? t('villeInconnue')}
                  </span>
                </span>
                <span className={cn('font-mono font-normal text-app-text-secondary', PETIT)}>
                  {day(c.tenant.created_at)}
                </span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Carte>
  );
}

/** Ce que les chiffres ne disent pas : la base ne sait pas repondre (`LIMITS`). */
function Limites() {
  const { t } = useMots();
  return (
    <p
      className={cn(
        'flex items-start gap-1.5 leading-4 text-app-text-muted max-xl:order-6 xl:col-span-12',
        PETIT,
      )}
    >
      <HugeiconsIcon icon={InformationCircleIcon} className="mt-px size-3.5 shrink-0" aria-hidden />
      <span>{t('limites')}</span>
    </p>
  );
}
