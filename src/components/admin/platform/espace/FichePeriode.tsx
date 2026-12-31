'use client';

import { cn } from '@/lib/utils';
import { noActionKey } from '../due-dates/presentation';
import { doitPayer, partRestante, vaPayer, type Client } from './client';
import { useEspace } from './contexte';
import { Carte, FILET, Illisible, Montant, Periode, PETIT } from './morceaux';
import { totalPaye } from './total-paye';
import type { Historique } from './use-historique';
import { useMots } from './use-mots';

/** Le moment fort de la fiche : ou en est la periode payee. */
export function FichePeriode({ client, historique }: { client: Client; historique: Historique }) {
  const { t, td, day, delai, statut } = useMots();
  const { now } = useEspace();
  const { due, tenant } = client;
  const compte = delai(client);
  const etat = client.suivi ? statut(due) : t(`etats.${client.etat}`);
  const pourquoi = client.suivi ? noActionKey(due) : null;
  const fini = due.endsAt !== null && Date.parse(due.endsAt) <= now;
  const debut = due.onTrial ? tenant.created_at : due.lastPayment?.date;
  const attendu = due.state === 'awaiting_payment';
  let titre: 'fermeParVous' | 'garde' | 'essai' | 'periode' = due.onTrial ? 'essai' : 'periode';
  if (tenant.suspended_at) titre = 'fermeParVous';
  else if (attendu && !due.closed) titre = 'garde';
  return (
    <Carte className="p-4 sm:p-5">
      <div className="pointer-events-none absolute inset-0 bg-radial-[at_100%_0%] from-(--bleu)/[0.07] to-transparent to-65% dark:from-(--bleu)/[0.16]" />
      <div className="relative">
        <p className="text-[13px] text-app-text-secondary max-md:text-sm">{t(`fiche.${titre}`)}</p>
        <p className="mt-1 text-balance text-[34px] font-semibold leading-10 tracking-tight sm:text-[40px] sm:leading-[46px]">
          {compte ?? etat}
        </p>
        {/* Ferme, attendu, ou sans geste possible : dire pourquoi, sous le chiffre. */}
        {((compte && (due.closed || attendu || client.etat === 'impaye')) || pourquoi) && (
          <p className="mt-1 text-[13px] text-app-text-secondary max-md:text-sm">
            {[compte && etat, pourquoi && td(`why.${pourquoi}`)].filter(Boolean).join('. ')}
          </p>
        )}
        <Periode restant={partRestante(client, now)} className="mt-5 h-2" />
        <div
          className={cn(
            'mt-2.5 flex flex-wrap justify-between gap-x-4 font-mono text-app-text-muted',
            PETIT,
          )}
        >
          <span>
            {debut && t(due.onTrial ? 'fiche.commence' : 'fiche.paye', { date: day(debut) })}
          </span>
          <span>
            {due.endsAt
              ? t(fini ? 'periode.fini' : 'fiche.jusquAu', { date: day(due.endsAt, true) })
              : t('periode.inconnue')}
          </span>
        </div>
        <Reperes client={client} historique={historique} />
      </div>
    </Carte>
  );
}

function Reperes({ client, historique }: { client: Client; historique: Historique }) {
  const { t, planName } = useMots();
  const { lastPayment, paidMonths, onTrial, autoRenews } = client.due;
  const plan = planName(client.tenant.subscription_plan);
  const duree = onTrial
    ? t('fiche.enEssai')
    : paidMonths && t('fiche.tousLes', { nombre: paidMonths });
  const somme = (montant: number, devise: string) => (
    <Montant montant={montant} devise={devise} className="" />
  );
  const total = typeof historique === 'string' ? null : totalPaye(historique.payments);
  const reperes: [string, React.ReactNode][] = [
    [t('fiche.formule'), duree ? `${plan}, ${duree}` : plan],
    [
      t('liste.colonnes.paiement'),
      lastPayment
        ? somme(lastPayment.amount, lastPayment.currency)
        : t(client.suivi ? (autoRenews ? 'paiement.carte' : 'paiement.aucun') : 'montantInconnu'),
    ],
    [
      t('fiche.total'),
      total
        ? total.map((s, i) => (
            <span key={s.devise}>
              {i > 0 && ' + '}
              {somme(s.montant, s.devise)}
            </span>
          ))
        : t(historique === 'en_cours' ? 'fiche.lecture' : 'montantInconnu'),
    ],
  ];
  return (
    <dl
      className={cn(
        'mt-5 grid grid-cols-2 gap-y-3 border-t pt-4 sm:flex sm:divide-x sm:divide-foreground/[0.1] dark:sm:divide-foreground/[0.08]',
        FILET,
      )}
    >
      {reperes.map(([mot, valeur]) => (
        <div key={mot} className="min-w-0 sm:px-6 sm:first:pl-0">
          <dt className={cn('text-app-text-muted', PETIT)}>{mot}</dt>
          <dd className="mt-0.5 text-[13px] font-medium tabular-nums max-md:text-sm">{valeur}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Ce qu'on attend de lui, et quand. Le montant est celui de son dernier paiement. */
export function ProchainPaiement({ client }: { client: Client }) {
  const { t, jourEntier } = useMots();
  const { now } = useEspace();
  const { due } = client;
  const { lastPayment, endsAt } = due;
  if (client.illisible) {
    return (
      <Carte className="p-4">
        <p className="text-[13px] text-app-text-secondary max-md:text-sm">{t('prochain.titre')}</p>
        <Illisible quoi={t('illisible.echeances')} className="mt-2" />
      </Carte>
    );
  }
  const doit = doitPayer(due);
  const date = endsAt ? jourEntier(endsAt) : null;

  let phrase: { mot: string; ton: string };
  if (!client.suivi) phrase = { mot: t('prochain.rien'), ton: 'text-app-text-muted' };
  else if (due.suspended) phrase = { mot: t('prochain.suspendu'), ton: 'text-app-text-muted' };
  else if (due.onTrial && !doit && due.state !== 'awaiting_payment') {
    phrase = { mot: t('prochain.essai'), ton: 'text-app-text-muted' };
  } else if (!date) phrase = { mot: t('prochain.sansDate'), ton: 'text-app-text-muted' };
  else if (doit) phrase = { mot: t('prochain.depuis', { date }), ton: 'text-status-error' };
  else {
    const proche = client.etat === 'bientot' || due.state === 'awaiting_payment';
    phrase = {
      mot: t(due.autoRenews ? 'prochain.carte' : 'prochain.le', { date }),
      ton:
        proche && vaPayer(due, new Date(now)) ? 'text-status-warning' : 'text-app-text-secondary',
    };
  }
  const attendu = client.suivi && !due.suspended && !due.autoRenews && lastPayment;
  return (
    <Carte className="p-4">
      <p className="text-[13px] text-app-text-secondary max-md:text-sm">{t('prochain.titre')}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
        {attendu ? (
          <Montant
            montant={lastPayment.amount}
            devise={lastPayment.currency}
            className="ml-[5.5px] text-xs font-normal text-app-text-muted max-md:text-[13px]"
          />
        ) : (
          t(due.suspended || !client.suivi ? 'prochain.aucun' : 'montantInconnu')
        )}
      </p>
      <p className={cn('mt-1', PETIT, phrase.ton)}>
        {phrase.mot}
        {attendu && <span className="text-app-text-muted"> · {t('prochain.estimation')}</span>}
      </p>
    </Carte>
  );
}
