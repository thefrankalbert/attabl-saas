'use client';

import { useRef } from 'react';
import {
  Call02Icon,
  Globe02Icon,
  Invoice01Icon,
  Mail01Icon,
  MoreHorizontalIcon,
  SecurityWarningIcon,
  Store01Icon,
  Time04Icon,
  ViewIcon,
  UserMultiple02Icon,
  WhatsappIcon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { DueDate } from '@/lib/billing/due-dates';
import type { PlatformTenantRow } from '@/types/platform-admin.types';
import { cn } from '@/lib/utils';
import { canKeepOpen, canRecordPayment, keepOpenKey, mainGesture } from './presentation';
import { useDueWords } from './use-due-words';

/** Les gestes d'une ligne : chacun ouvre une fenetre ou une action deja existante. */
export type DueGesture =
  | 'renew'
  | 'keep_open'
  | 'lift_suspension'
  | 'confirm_payment'
  | 'domain'
  | 'file'
  | 'team'
  | 'view'
  | 'suspend'
  | 'close';

const ITEM = 'min-h-11 cursor-pointer gap-3';
export function RowMenu({
  due,
  tenant,
  now,
  onGesture,
  followed = true,
  onFile = false,
  className,
}: {
  due: DueDate;
  /** La ligne du restaurant : elle porte les regles partagees avec le serveur. */
  tenant: PlatformTenantRow | undefined;
  now: number;
  onGesture: (gesture: DueGesture) => void;
  /** Faux : aucune echeance lue, donc rien a dire du dernier paiement ni du rappel. */
  followed?: boolean;
  /** Le menu est deja sur la fiche du restaurant. */
  onFile?: boolean;
  className?: string;
}) {
  // Le geste part une fois le menu ferme : a la fermeture de sa fenetre, le focus
  // revient ainsi sur ce bouton et non sur une ligne de menu disparue.
  const choisi = useRef<DueGesture | null>(null);
  const choisir = (gesture: DueGesture) => () => {
    choisi.current = gesture;
  };
  const { t, planLine, lastPayment, lastReminder } = useDueWords();
  const { phone, email } = due.contact;
  // Deja ferme (gel, suspension) : rien a suspendre.
  const canSuspend = !!tenant?.is_active;
  // Le geste principal a deja son bouton : le menu porte les autres.
  const main = mainGesture(due, tenant, now)?.gesture;
  const extendable = main !== 'keep_open' && canKeepOpen(due, tenant, now);
  const recordable = main !== 'renew' && canRecordPayment(due, tenant, followed);
  // "Plus longtemps" quand il tient deja sans paiement.
  const longer = due.state === 'trial' || due.state === 'awaiting_payment';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={cn('size-11', className)}
          aria-label={t('menu.open', { name: due.name })}
        >
          <HugeiconsIcon icon={MoreHorizontalIcon} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-72"
        onCloseAutoFocus={() => {
          const gesture = choisi.current;
          choisi.current = null;
          if (gesture) onGesture(gesture);
        }}
      >
        <DropdownMenuLabel className="space-y-0.5">
          <p>{due.name}</p>
          <p className="text-xs font-normal text-app-text-secondary">
            <span className="block">{planLine(due)}</span>
            {followed && <span className="block">{lastPayment(due)}</span>}
            {followed && <span className="block">{lastReminder(due)}</span>}
          </p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {phone && (
          <>
            <DropdownMenuItem asChild className={ITEM}>
              <a href={`tel:${phone.replace(/ /g, '')}`}>
                <HugeiconsIcon icon={Call02Icon} /> {t('menu.call', { phone })}
              </a>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className={ITEM}>
              <a
                href={`https://wa.me/${phone.replace(/\D/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <HugeiconsIcon icon={WhatsappIcon} /> {t('menu.whatsapp')}
              </a>
            </DropdownMenuItem>
          </>
        )}
        {email && (
          <DropdownMenuItem asChild className={ITEM}>
            <a href={`mailto:${email}`}>
              <HugeiconsIcon icon={Mail01Icon} /> {t('menu.email')}
            </a>
          </DropdownMenuItem>
        )}
        {!phone && !email && (
          <DropdownMenuItem disabled className={ITEM}>
            <HugeiconsIcon icon={Call02Icon} /> {t('menu.noContact')}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        {recordable && (
          <DropdownMenuItem className={ITEM} onSelect={choisir('renew')}>
            <HugeiconsIcon icon={Invoice01Icon} /> {t('menu.recordPayment')}
          </DropdownMenuItem>
        )}
        {extendable && (
          <DropdownMenuItem className={ITEM} onSelect={choisir('keep_open')}>
            <HugeiconsIcon icon={Time04Icon} />{' '}
            {t(longer ? 'menu.keepLonger' : `actions.${keepOpenKey(due)}`)}
          </DropdownMenuItem>
        )}
        {!onFile && (
          <DropdownMenuItem className={ITEM} onSelect={choisir('file')}>
            <HugeiconsIcon icon={ViewIcon} /> {t('menu.file')}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem className={ITEM} onSelect={choisir('team')}>
          <HugeiconsIcon icon={UserMultiple02Icon} /> {t('menu.team')}
        </DropdownMenuItem>
        <DropdownMenuItem className={ITEM} onSelect={choisir('domain')}>
          <HugeiconsIcon icon={Globe02Icon} /> {t('menu.domain')}
        </DropdownMenuItem>
        <DropdownMenuItem className={ITEM} onSelect={choisir('view')}>
          <HugeiconsIcon icon={Store01Icon} /> {t('menu.view')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className={`${ITEM} text-app-text-secondary`} onSelect={choisir('close')}>
          <HugeiconsIcon icon={SecurityWarningIcon} />{' '}
          {t(canSuspend ? 'menu.suspendOrDelete' : 'menu.delete')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
