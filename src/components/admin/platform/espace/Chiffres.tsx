'use client';

import {
  AlarmClockIcon,
  ArrowDownRight01Icon,
  ArrowUpRight01Icon,
  Calendar03Icon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { cn } from '@/lib/utils';
import type { ExpectedMoney, PlatformDashboard } from '@/services/platform-dashboard.service';
import { Chiffre, GrandeSomme } from './Chiffre';
import { doitPayer, GROUPES, vaPayer, type Client, type Groupe } from './clients';
import { useEspace } from './contexte';
import { MiniCourbe } from './GraphiqueEncaisse';
import { ecart, estVide, manquants, totalDe } from './montants';
import { Pile } from './morceaux';
import { useMots } from './use-mots';

const BARRE: Record<Groupe, string> = {
  paying: 'bg-app-text',
  trial: 'bg-app-text/45',
  unpaid: 'bg-status-error',
  closed: 'bg-app-text/15',
  unknown: 'bg-status-warning',
};

/** Les quatre chiffres du haut. Un bloc `null` dit que sa lecture a rate. */
export function Chiffres({
  chiffres,
  clients,
}: {
  chiffres: PlatformDashboard;
  clients: Client[];
}) {
  const { t } = useMots();
  const { now } = useEspace();
  const { late, expectedWithin30Days: attendu, endedTrials, trialsEndingWithin30Days } = chiffres;
  const noms = (garde: (c: Client) => boolean) =>
    clients.filter((c) => c.suivi && garde(c)).map((c) => c.nom);

  return (
    <div className="grid grid-cols-2 gap-3 md:gap-4 max-xl:order-2 xl:col-span-12 xl:grid-cols-4">
      <Encaisse mois={chiffres.collected} />
      <Chiffre
        titre={
          <>
            {t('retard.titre')}
            <Pile noms={noms((c) => doitPayer(c.due))} />
          </>
        }
        valeur={late && <SommeAttendue money={late} />}
        echec={late ? undefined : t('illisible.echeances')}
        filigrane={AlarmClockIcon}
      >
        {late && late.restaurants > 0 && (
          <>
            <span className="text-status-error">
              {t('retard.nombre', { nombre: late.restaurants })}
            </span>
            {t('retard.aRelancer')}
            <Manquants money={late} />
          </>
        )}
        {late?.restaurants === 0 &&
          // Un essai fini n'est pas une dette : dit a part, jamais dans la somme.
          (endedTrials ? t('retard.essaisFinis', { nombre: endedTrials }) : t('retard.personne'))}
      </Chiffre>
      <Chiffre
        titre={
          <>
            {t('attendu.titre')}
            <Pile noms={noms((c) => vaPayer(c.due, new Date(now)))} />
          </>
        }
        valeur={attendu && <SommeAttendue money={attendu} />}
        echec={attendu ? undefined : t('illisible.echeances')}
        filigrane={Calendar03Icon}
      >
        {attendu && attendu.restaurants > 0 && (
          <>
            {t('attendu.nombre', { nombre: attendu.restaurants })}
            <Manquants money={attendu} />
          </>
        )}
        {attendu?.restaurants === 0 &&
          (trialsEndingWithin30Days
            ? t('attendu.essais', { nombre: trialsEndingWithin30Days })
            : t('attendu.aucun'))}
      </Chiffre>
      <Repartition comptes={chiffres.clients} />
    </div>
  );
}

function SommeAttendue({ money }: { money: ExpectedMoney }) {
  const { t } = useMots();
  return money.amounts ? <GrandeSomme amounts={money.amounts} /> : t('montantInconnu');
}

/** Une somme incomplete dit combien de restaurants lui manquent. */
function Manquants({ money }: { money: ExpectedMoney }) {
  const { t } = useMots();
  if (manquants(money) === 0) return null;
  return (
    <span className="basis-full text-status-warning">
      {t('manquants', { total: manquants(money), carte: money.byCard })}
    </span>
  );
}

function Encaisse({ mois }: { mois: PlatformDashboard['collected'] }) {
  const { t, mois: nomDuMois } = useMots();
  const courant = mois?.at(-1);
  const avant = mois?.at(-2);
  if (!mois || !courant || !avant) {
    return (
      <Chiffre titre={t('encaisse.titreSeul')} valeur={null} echec={t('illisible.paiements')} />
    );
  }
  const pourcent = ecart(mois);
  return (
    <Chiffre
      titre={t('encaisse.titre', { mois: nomDuMois(courant.month, 'long') })}
      valeur={<GrandeSomme amounts={courant} />}
      fond={
        !estVide(totalDe(mois)) && (
          <MiniCourbe
            mois={mois}
            className="pointer-events-none absolute bottom-0 left-[52%] right-0 h-12 opacity-80 [mask-image:linear-gradient(to_right,transparent,black_50%)] max-sm:hidden"
          />
        )
      }
    >
      {pourcent === null ? (
        t(estVide(courant) ? 'encaisse.rien' : 'encaisse.sansComparaison')
      ) : (
        <>
          <span className={cn('flex items-center', pourcent >= 0 && 'text-status-success')}>
            <HugeiconsIcon
              icon={pourcent >= 0 ? ArrowUpRight01Icon : ArrowDownRight01Icon}
              className="size-3.5"
              aria-hidden
            />
            {pourcent > 0 && '+'}
            {pourcent} %
          </span>
          {t('encaisse.contre', { mois: nomDuMois(avant.month, 'long') })}
        </>
      )}
    </Chiffre>
  );
}

function Repartition({ comptes }: { comptes: PlatformDashboard['clients'] }) {
  const { t } = useMots();
  if (!comptes) {
    return <Chiffre titre={t('clients.titre')} valeur={null} echec={t('illisible.clients')} />;
  }
  const presents = GROUPES.filter((g) => comptes[g] > 0);
  const total = GROUPES.reduce((s, g) => s + comptes[g], 0);
  return (
    <Chiffre
      titre={
        <>
          {t('clients.titre')}
          {comptes.arrivedThisMonth > 0 && (
            <span className="rounded-md bg-status-success-bg px-1.5 py-0.5 text-xs font-medium text-status-success max-md:text-[13px]">
              {t('clients.arrives', { nombre: comptes.arrivedThisMonth })}
            </span>
          )}
        </>
      }
      valeur={total}
      unite={t('clients.dont', { nombre: comptes.paying })}
    >
      <span>
        {presents
          .filter((g) => g !== 'paying')
          .map((g) => t(`clients.${g}`, { nombre: comptes[g] }))
          .join(' · ')}
      </span>
      <span className="mt-1.5 flex h-1.5 w-full gap-0.5" aria-hidden>
        {presents.map((g) => (
          <span key={g} className={cn('rounded-full', BARRE[g])} style={{ flexGrow: comptes[g] }} />
        ))}
      </span>
    </Chiffre>
  );
}
