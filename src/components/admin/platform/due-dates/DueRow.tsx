'use client';

import {
  Call02Icon,
  Calendar03Icon,
  CreditCardIcon,
  HelpCircleIcon,
  Mail01Icon,
  SquareLock02Icon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Item, ItemActions, ItemContent, ItemMedia } from '@/components/ui/item';
import type { DueDate } from '@/lib/billing/due-dates';
import type { PlatformTenantRow } from '@/types/platform-admin.types';
import { cn } from '@/lib/utils';
import { DISCRET } from '../espace/morceaux';
import {
  daysBlock,
  isUrgent,
  mainGesture,
  noActionKey,
  paymentOf,
  remainingBlock,
  statusOf,
  type Tone,
} from './presentation';
import { RowMenu, type DueGesture } from './RowMenu';
import { UrgentButton } from './UrgentButton';
import { useDueWords } from './use-due-words';

const BLOCK: Record<Tone, string> = {
  red: 'bg-status-error-bg text-status-error',
  orange: 'bg-status-warning-bg text-status-warning',
  blue: 'bg-status-info-bg text-status-info',
  green: 'bg-app-elevated text-app-text-secondary',
  gray: 'bg-app-elevated text-app-text-secondary',
};

const BADGE = {
  red: 'destructive',
  orange: 'warning',
  blue: 'info',
  green: 'success',
  gray: 'secondary',
} as const;

/** La variante `destructive` du badge est pleine : ici, le rouge pale du jeton. */
const BADGE_RED = 'border-transparent bg-status-error-bg text-status-error';

const WORD_ICONS = {
  closed: SquareLock02Icon,
  refused: CreditCardIcon,
  unpaid: CreditCardIcon,
  inProgress: CreditCardIcon,
  toCheck: HelpCircleIcon,
  today: Calendar03Icon,
};

/** Le nombre de jours, lisible a bout de bras : "Reste 3 jours", "Retard 5 jours". */
function Days({ due, now, tone }: { due: DueDate; now: number; tone: Tone }) {
  const { t } = useDueWords();
  const block = daysBlock(due, now);
  const icon = 'word' in block ? WORD_ICONS[block.word] : null;
  return (
    <ItemMedia
      className={cn(
        'row-span-2 w-16 flex-col gap-0.5 self-start rounded-lg py-1.5 text-xs font-medium md:self-center lg:row-span-1',
        BLOCK[tone],
      )}
    >
      {'word' in block ? (
        <>
          {icon && <HugeiconsIcon icon={icon} className="my-1 size-5" aria-hidden />}
          <span>{t(`days.${block.word}`)}</span>
        </>
      ) : (
        <>
          <span>{t(`days.${block.label}`)}</span>
          <span className="text-xl leading-none font-semibold tabular-nums">{block.days}</span>
          <span>{t('days.unit', { count: block.days })}</span>
        </>
      )}
    </ItemMedia>
  );
}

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
      className={cn(DISCRET, 'size-9 shrink-0 max-lg:size-11')}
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

export function DueRow({
  due,
  tenant,
  now,
  rank,
  disabled,
  onGesture,
}: {
  due: DueDate;
  tenant: PlatformTenantRow | undefined;
  now: number;
  rank: number;
  disabled: boolean;
  onGesture: (due: DueDate, gesture: DueGesture) => void;
}) {
  const { t, day, planLine, lastPayment, lastReminder } = useDueWords();
  const status = statusOf(due);
  const urgent = isUrgent(due);
  const explanation = noActionKey(due);
  const main = mainGesture(due, tenant, now);
  const { answer, rest } = paymentOf(due, now);
  const block = due.suspended ? remainingBlock(due) : null;
  // L'annee ne s'ecrit que pour une date lointaine.
  const date = rest?.date ? day(rest.date, (due.daysLeft ?? 0) > 180) : '';
  const badge = status.freeze
    ? t('status.closed', { reason: t(`freezes.${status.freeze}`) })
    : status.method
      ? t(`awaited.${status.method}`)
      : t(`status.${status.key}`);

  return (
    <Item
      role="listitem"
      className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 gap-y-1 p-3 md:grid-cols-[auto_minmax(0,1fr)_15rem_auto] md:gap-x-4 md:gap-y-1.5 md:px-4 md:py-3 lg:grid-cols-[auto_minmax(0,1fr)_minmax(0,22rem)_12rem_auto]"
    >
      <Days due={due} now={now} tone={status.tone} />

      <ItemContent className="min-w-0 gap-1 md:self-end lg:self-center">
        <h3 className="text-base leading-snug font-medium lg:text-sm text-pretty break-words">
          {due.name}
        </h3>
        <Badge
          variant={BADGE[status.tone]}
          className={cn('w-fit rounded-md font-medium', status.tone === 'red' && BADGE_RED)}
        >
          {badge}
        </Badge>
      </ItemContent>

      <div className="col-span-2 col-start-2 row-start-2 min-w-0 text-sm text-app-text-secondary md:col-span-1 lg:text-[13px] md:col-start-2 md:space-y-0.5 lg:col-start-3 lg:row-start-1">
        <p>
          <span className="font-medium text-app-text">{t(`answer.${answer}`, { date })}</span>
          {rest && rest.key !== 'date' && `, ${t(`rest.${rest.key}`, { date })}`}
        </p>
        {/* Sur telephone, ces deux lignes sont en tete du menu "..." : la liste reste courte. */}
        <p className="hidden md:block">{planLine(due)}</p>
        <p className="hidden md:block">{lastPayment(due)}</p>
        {block && <p>{t('staysClosed', { reason: t(`freezes.${block}`) })}</p>}
        {urgent && <p>{lastReminder(due)}</p>}
      </div>

      {(main || explanation) && (
        <ItemActions className="col-span-3 row-start-3 mt-1 gap-2 md:col-span-1 md:col-start-3 md:row-span-2 md:row-start-1 md:mt-0 lg:col-start-4 lg:row-span-1">
          {main && (
            <UrgentButton
              urgent={urgent}
              rank={rank}
              className="min-w-0 flex-1 px-3"
              disabled={disabled}
              onClick={() => onGesture(due, main.gesture)}
            >
              {t(`actions.${main.key}`)}
            </UrgentButton>
          )}
          {explanation && (
            <p className="flex-1 text-sm text-app-text-secondary lg:text-[13px]">
              {t(`why.${explanation}`)}
            </p>
          )}
          {urgent && <Reach due={due} />}
        </ItemActions>
      )}

      <div className="col-start-3 row-start-1 -mt-1 -mr-2 self-start md:col-start-4 md:row-span-2 md:mt-0 md:self-center lg:col-start-5 lg:row-span-1">
        <RowMenu
          due={due}
          tenant={tenant}
          now={now}
          onGesture={(gesture) => onGesture(due, gesture)}
        />
      </div>
    </Item>
  );
}
