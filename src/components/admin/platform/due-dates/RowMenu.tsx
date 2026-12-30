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
/** La duree la plus longue de "Garder ouvert" : au-dela, rien ne prolongerait. */
const LONGEST_KEEP_OPEN = 30;

export function RowMenu({
  due,
  onGesture,
}: {
  due: DueDate;
  onGesture: (gesture: DueGesture) => void;
}) {
  const { t, planLine, lastPayment, lastReminder } = useDueWords();
  const { phone, email } = due.contact;
  const extendable =
    due.state === 'trial' && !due.suspended && (due.daysLeft ?? 0) < LONGEST_KEEP_OPEN;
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
        {due.action !== 'renew' && !due.autoRenews && !due.suspended && (
          <DropdownMenuItem className={ITEM} onSelect={() => onGesture('renew')}>
            <ReceiptText /> {t('menu.recordPayment')}
          </DropdownMenuItem>
        )}
        {extendable && (
          <DropdownMenuItem className={ITEM} onSelect={() => onGesture('keep_open')}>
            <CalendarClock /> {t('menu.keepLonger')}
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
          <ShieldAlert /> {t(due.suspended ? 'menu.delete' : 'menu.suspendOrDelete')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
