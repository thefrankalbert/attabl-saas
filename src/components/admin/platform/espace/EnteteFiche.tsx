'use client';

import {
  ArrowLeft01Icon,
  Call02Icon,
  Mail01Icon,
  SquareLock02Icon,
  Time04Icon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { canKeepOpen, canRecordPayment, mainGesture } from '../due-dates/presentation';
import { RowMenu } from '../due-dates/RowMenu';
import type { Client } from './client';
import { useEspace } from './contexte';
import { ACCENT, DISCRET, EtatBadge, Initiales, PETIT } from './morceaux';
import { useMots } from './use-mots';

const GESTE = 'gap-1.5 text-[13px] max-md:order-3 max-md:h-11 max-md:flex-1 max-md:px-2';

/** Qui est ce client, et ce qu'on peut faire pour lui. Le geste principal est seul en bleu. */
export function EnteteFiche({
  client,
  dernierLien,
  onRetour,
  onRenvoyer,
}: {
  client: Client;
  dernierLien: string | undefined;
  onRetour: () => void;
  onRenvoyer: () => void;
}) {
  const { t, formule, jourEntier } = useMots();
  const { pending } = useEspace();
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Button
          variant="ghost"
          size="icon"
          onClick={onRetour}
          aria-label={t('fiche.retour')}
          className={cn(DISCRET, 'size-9 max-md:size-11')}
        >
          <HugeiconsIcon icon={ArrowLeft01Icon} />
        </Button>
        <Initiales
          nom={client.nom}
          className="size-11 rounded-xl [&_span]:rounded-xl [&_span]:text-sm"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2.5">
            <h2
              className="truncate text-xl font-semibold tracking-tight max-md:whitespace-normal"
              title={client.nom}
              data-troncature-voulue=""
            >
              {client.nom}
            </h2>
            <EtatBadge etat={client.etat} />
          </div>
          <p className={cn('mt-0.5 truncate text-app-text-muted', PETIT)}>
            {t('fiche.depuis', {
              formule: formule(client),
              date: jourEntier(client.tenant.created_at, true),
            })}
          </p>
        </div>
        <Gestes client={client} />
      </div>
      {dernierLien && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-warning/30 bg-status-warning-bg px-4 py-3">
          <p className="text-[13px] max-md:text-sm">
            <span className="font-medium text-status-warning">{t('fiche.enAttente')}</span>{' '}
            <span className="text-app-text-secondary">
              {t('fiche.dernierLien', { date: jourEntier(dernierLien) })}
            </span>
          </p>
          <Button
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={onRenvoyer}
            className={cn(DISCRET, 'text-[13px] max-md:h-11 max-md:w-full')}
          >
            {t('fiche.renvoyer')}
          </Button>
        </div>
      )}
    </>
  );
}

function Gestes({ client }: { client: Client }) {
  const { t, td } = useMots();
  const { now, pending, onGeste } = useEspace();
  const { due, tenant } = client;
  const { phone, email } = due.contact;
  const geste = mainGesture(due, tenant, now);
  // Suspendu ou Orange Money a confirmer : ce geste passe avant tout paiement saisi.
  const avant = geste?.gesture === 'lift_suspension' || geste?.gesture === 'confirm_payment';
  const paiement = canRecordPayment(due, tenant);
  return (
    <div className="flex flex-wrap items-center gap-2 max-xl:basis-full">
      {(avant || paiement) && (
        <Button
          size="sm"
          disabled={pending}
          onClick={() => onGeste(client, avant ? geste.gesture : 'renew')}
          className={cn(
            ACCENT,
            'text-[13px] max-md:order-1 max-md:h-11 max-md:flex-1 max-md:basis-[70%] max-md:text-sm',
          )}
        >
          {avant ? td(`actions.${geste.key}`) : td('menu.recordPayment')}
        </Button>
      )}
      {canKeepOpen(due, tenant, now) && (
        <Button
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() => onGeste(client, 'keep_open')}
          className={cn(DISCRET, GESTE)}
        >
          <HugeiconsIcon icon={Time04Icon} className="text-app-text-muted max-md:hidden" />
          {td(due.action === 'reopen' ? 'actions.reopen' : 'actions.keep_open')}
        </Button>
      )}
      {(phone || email) && (
        <Button asChild variant="ghost" size="sm" className={cn(DISCRET, GESTE)}>
          <a href={phone ? `tel:${phone.replace(/ /g, '')}` : `mailto:${email}`}>
            <HugeiconsIcon
              icon={phone ? Call02Icon : Mail01Icon}
              className="text-app-text-muted"
              aria-hidden
            />
            {t(phone ? 'fiche.appeler' : 'fiche.ecrire')}
          </a>
        </Button>
      )}
      {tenant.is_active && (
        <Button
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() => onGeste(client, 'suspend')}
          className={cn(DISCRET, GESTE)}
        >
          <HugeiconsIcon icon={SquareLock02Icon} className="text-status-error" />
          {t('fiche.suspendre')}
        </Button>
      )}
      <RowMenu
        due={due}
        tenant={tenant}
        now={now}
        followed={client.suivi}
        onFile
        onGesture={(g) => onGeste(client, g)}
        className={cn(DISCRET, 'size-9 text-app-text-muted max-md:order-2 max-md:size-11')}
      />
    </div>
  );
}
