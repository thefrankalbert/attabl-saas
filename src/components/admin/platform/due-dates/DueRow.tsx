'use client';

import { Call02Icon, Mail01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import type { DueDate } from '@/lib/billing/due-dates';
import { cn } from '@/lib/utils';
import { BoutonGeste } from '../espace/BoutonGeste';
import { tonDe, type Client } from '../espace/client';
import { useEspace } from '../espace/contexte';
import { DISCRET, EtatBadge, FILET, Initiales, PETIT } from '../espace/morceaux';
import { useMots } from '../espace/use-mots';
import { isUrgent, noActionKey, paymentOf, remainingBlock } from './presentation';
import { RowMenu } from './RowMenu';
import { useDueWords } from './use-due-words';

/** Joindre le gerant sans ouvrir le menu : appel, sinon e-mail. */
function Reach({ due }: { due: DueDate }) {
  const { t } = useDueWords();
  const { phone, email } = due.contact;
  if (!phone && !email) return null;
  return (
    <Button
      asChild
      variant="ghost"
      size="icon"
      className={cn(DISCRET, 'size-8 shrink-0 max-lg:size-11')}
    >
      {phone ? (
        <a href={`tel:${phone.replace(/ /g, '')}`} aria-label={t('callName', { name: due.name })}>
          <HugeiconsIcon icon={Call02Icon} />
        </a>
      ) : (
        <a href={`mailto:${email}`} aria-label={t('writeName', { name: due.name })}>
          <HugeiconsIcon icon={Mail01Icon} />
        </a>
      )}
    </Button>
  );
}

/**
 * Une echeance : meme nom, memes initiales, meme etat et meme raison que sur les pages
 * Clients et Vue d'ensemble, plus la reponse a "est-ce paye ?". Les paliers comptent les
 * 248 px du menu : deux colonnes a partir de `lg` (liste de 736 px), une seule rangee a partir de `xl`.
 */
export function DueRow({ client }: { client: Client }) {
  const { due, tenant } = client;
  const { t, day, planLine, lastPayment, lastReminder } = useDueWords();
  const { raison, periode } = useMots();
  const { now, ouvrirFiche, onGeste } = useEspace();
  const urgent = isUrgent(due);
  const explanation = noActionKey(due);
  const { answer, rest } = paymentOf(due, now);
  const block = due.suspended ? remainingBlock(due) : null;
  // L'annee ne s'ecrit que pour une date lointaine.
  const date = rest?.date ? day(rest.date, (due.daysLeft ?? 0) > 180) : '';

  return (
    <li
      className={cn(
        'grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-t px-3 py-3 first:border-t-0 lg:grid-cols-[auto_minmax(0,1fr)_12rem_auto] lg:px-4 xl:grid-cols-[auto_minmax(0,1fr)_minmax(0,21rem)_12rem_auto] xl:gap-x-4',
        FILET,
      )}
    >
      <Initiales nom={client.nom} className="self-start max-md:size-9 xl:self-center" />

      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h4 className="min-w-0 text-[13px] font-medium leading-5 text-app-text max-md:text-[15px]">
            <Button
              variant="ghost"
              onClick={() => ouvrirFiche(client.id)}
              className="h-auto justify-start whitespace-normal rounded-md p-0 text-left text-[length:inherit] font-medium leading-[inherit] text-app-text hover:bg-transparent max-lg:relative max-lg:z-[1] max-lg:-my-2 max-lg:min-h-11"
            >
              {client.nom}
            </Button>
          </h4>
          <EtatBadge etat={client.etat} />
        </div>
        <p className={cn('text-app-text-muted', PETIT)}>
          <span className={tonDe(client)}>{due.suspended ? periode(client) : raison(client)}</span>
          {` · ${planLine(due)}`}
        </p>
      </div>

      <div
        className={cn(
          'col-span-2 col-start-2 row-start-2 text-app-text-muted lg:col-span-1 lg:col-start-2 xl:col-start-3 xl:row-start-1',
          PETIT,
        )}
      >
        <p className="text-app-text-secondary">
          <span className="font-medium text-app-text">{t(`answer.${answer}`, { date })}</span>
          {rest && rest.key !== 'date' && `, ${t(`rest.${rest.key}`, { date })}`}
        </p>
        {/* Au telephone, cette ligne est en tete du menu "..." : la liste reste courte. */}
        <p className="max-md:hidden">{lastPayment(due)}</p>
        {block && <p>{t('staysClosed', { reason: t(`freezes.${block}`) })}</p>}
        {urgent && <p>{lastReminder(due)}</p>}
      </div>

      <div className="col-span-3 row-start-3 mt-1 flex flex-wrap items-center gap-2 lg:col-span-1 lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:mt-0 lg:justify-end xl:col-start-4 xl:row-span-1">
        {explanation && (
          <p className={cn('basis-full text-app-text-secondary lg:text-right', PETIT)}>
            {t(`why.${explanation}`)}
          </p>
        )}
        <BoutonGeste client={client} className="flex-1 max-lg:h-11 lg:flex-none" />
        {urgent && <Reach due={due} />}
      </div>

      <div className="col-start-3 row-start-1 self-start lg:col-start-4 lg:row-span-2 lg:self-center xl:col-start-5 xl:row-span-1">
        <RowMenu
          due={due}
          tenant={tenant}
          now={now}
          onGesture={(gesture) => onGeste(client, gesture)}
          className="size-8 text-app-text-muted max-lg:size-11"
        />
      </div>
    </li>
  );
}
