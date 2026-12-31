'use client';

import {
  CalendarClock,
  Eye,
  Globe,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Phone,
  ReceiptText,
  ShieldAlert,
  Users,
} from 'lucide-react';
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
import { keepOpenRefusal } from '@/lib/billing/keep-open';
import type { PlatformTenantRow } from '@/types/platform-admin.types';
import { useDueWords } from './use-due-words';

/** Les gestes d'une ligne : chacun ouvre une fenetre ou une action deja existante. */
export type DueGesture =
  | 'renew'
  | 'keep_open'
  | 'lift_suspension'
  | 'confirm_payment'
  | 'domain'
  | 'team'
  | 'view'
  | 'close';

const ITEM = 'min-h-11 cursor-pointer gap-3';
/** Gels que la base refuse de lever par un paiement saisi ici. */
const NO_MANUAL_PAYMENT = ['dispute', 'stripe_unpaid'];
/** La duree la plus longue de "Garder ouvert" : au-dela, rien ne prolongerait. */
const LONGEST_KEEP_OPEN = 30;

export function RowMenu({
  due,
  tenant,
  now,
  onGesture,
}: {
  due: DueDate;
  /** La ligne du restaurant : elle porte les regles partagees avec le serveur. */
  tenant: PlatformTenantRow | undefined;
  now: number;
  onGesture: (gesture: DueGesture) => void;
}) {
  const { t, planLine, lastPayment, lastReminder } = useDueWords();
  const { phone, email } = due.contact;
  // Deja ferme (gel, suspension) : rien a suspendre, comme dans l'onglet Restaurants.
  const canSuspend = !!tenant?.is_active;
  // Meme regle que le bouton de l'onglet Restaurants et que le serveur.
  const extendable =
    !!tenant &&
    !keepOpenRefusal(tenant, now) &&
    due.action !== 'keep_open' &&
    due.action !== 'reopen' &&
    (due.daysLeft ?? 0) < LONGEST_KEEP_OPEN;
  // "Plus longtemps" quand il tient deja sans paiement.
  const longer = due.state === 'trial' || due.state === 'awaiting_payment';
  const recordable =
    due.action !== 'renew' &&
    !due.autoRenews &&
    !due.suspended &&
    !NO_MANUAL_PAYMENT.includes(due.freezeReason ?? '') &&
    !(tenant?.subscription_status === 'frozen' && !tenant.freeze_reason);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-11"
          aria-label={t('menu.open', { name: due.name })}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="space-y-0.5">
          <p>{due.name}</p>
          <p className="text-xs font-normal text-app-text-secondary">
            <span className="block">{planLine(due)}</span>
            <span className="block">{lastPayment(due)}</span>
            <span className="block">{lastReminder(due)}</span>
          </p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {phone && (
          <>
            <DropdownMenuItem asChild className={ITEM}>
              <a href={`tel:${phone.replace(/ /g, '')}`}>
                <Phone /> {t('menu.call', { phone })}
              </a>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className={ITEM}>
              <a
                href={`https://wa.me/${phone.replace(/\D/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle /> {t('menu.whatsapp')}
              </a>
            </DropdownMenuItem>
          </>
        )}
        {email && (
          <DropdownMenuItem asChild className={ITEM}>
            <a href={`mailto:${email}`}>
              <Mail /> {t('menu.email')}
            </a>
          </DropdownMenuItem>
        )}
        {!phone && !email && (
          <DropdownMenuItem disabled className={ITEM}>
            <Phone /> {t('menu.noContact')}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        {recordable && (
          <DropdownMenuItem className={ITEM} onSelect={() => onGesture('renew')}>
            <ReceiptText /> {t('menu.recordPayment')}
          </DropdownMenuItem>
        )}
        {extendable && (
          <DropdownMenuItem className={ITEM} onSelect={() => onGesture('keep_open')}>
            <CalendarClock /> {t(longer ? 'menu.keepLonger' : 'actions.keep_open')}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem className={ITEM} onSelect={() => onGesture('team')}>
          <Users /> {t('menu.team')}
        </DropdownMenuItem>
        <DropdownMenuItem className={ITEM} onSelect={() => onGesture('domain')}>
          <Globe /> {t('menu.domain')}
        </DropdownMenuItem>
        <DropdownMenuItem className={ITEM} onSelect={() => onGesture('view')}>
          <Eye /> {t('menu.view')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className={`${ITEM} text-app-text-secondary`}
          onSelect={() => onGesture('close')}
        >
          <ShieldAlert /> {t(canSuspend ? 'menu.suspendOrDelete' : 'menu.delete')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
