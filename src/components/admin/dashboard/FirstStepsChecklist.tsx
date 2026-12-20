import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Tick02Icon, WhatsappIcon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Progress, ProgressValue } from '@/components/shared/progress';
import { WHATSAPP_LINK } from '@/components/marketing/home/whatsapp';
import { cn } from '@/lib/utils';
import { buildRoleConfig } from '@/lib/role-config';
import type { StaffPoste } from '@/types/permission.types';

/** `null`: etape non montree (le membre ne peut pas en ouvrir le lien). */
export interface FirstStepsState {
  /** Un client a deja commande depuis un QR (commande de table sans caissier ni serveur). */
  qr: boolean | null;
  /** Au moins un autre membre actif que le proprietaire. */
  team: boolean | null;
  /** Au moins une commande payee. */
  sale: boolean | null;
}

interface FirstStepsChecklistProps {
  state: FirstStepsState;
  adminBase: string;
  /** Postes de depart de l'etablissement : l'aide de l'etape "equipe" les nomme. */
  teamPostes?: readonly StaffPoste[];
}

/**
 * "Premiers pas" du restaurateur: jusqu'a trois gestes, coches d'apres les
 * donnees reelles du restaurant (jamais d'une case cliquee). Disparait des que
 * les gestes montres sont faits.
 */
export function FirstStepsChecklist({ state, adminBase, teamPostes }: FirstStepsChecklistProps) {
  const t = useTranslations('admin.firstStepsChecklist');
  const roles = buildRoleConfig(useTranslations('users'));
  const teamHint =
    teamPostes && teamPostes.length > 0
      ? t('team.hintSuggested', { postes: teamPostes.map((p) => roles[p].label).join(', ') })
      : t('team.hint');
  const steps = [
    { key: 'qr', done: state.qr, href: `${adminBase}/qr-codes` },
    { key: 'team', done: state.team, href: `${adminBase}/users` },
    { key: 'sale', done: state.sale, href: `${adminBase}/pos` },
  ].flatMap((s) => (s.done === null ? [] : [{ ...s, done: s.done }]));
  if (steps.every((s) => s.done)) return null;

  const doneCount = steps.filter((s) => s.done).length;
  const percent = Math.round((doneCount / steps.length) * 100);

  return (
    <Card role="region" aria-labelledby="first-steps-title" className="p-4 sm:p-5">
      <Progress
        value={percent}
        aria-valuenow={percent}
        aria-label={t('progressLabel', { done: doneCount, total: steps.length })}
        className="items-center justify-between gap-x-4 gap-y-3 [&_[data-slot=progress-track]]:h-1.5"
      >
        <h2 id="first-steps-title" className="text-sm font-semibold text-[var(--foreground)]">
          {t('title')}
        </h2>
        <ProgressValue className="text-xs font-medium text-[var(--muted-foreground)]">
          {() => t('progress', { done: doneCount, total: steps.length, percent })}
        </ProgressValue>
      </Progress>
      {/* auto-fit natif: la largeur utile depend de la barre laterale (depliee a 768 px,
          trois colonnes tombaient a 130 px). */}
      <ul className="mt-3 grid gap-2 grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]">
        {steps.map((step) => (
          <li key={step.key}>
            <Button
              asChild
              variant="ghost"
              className="h-full min-h-[56px] w-full items-start justify-start gap-3 whitespace-normal rounded-lg border border-[var(--border)] p-3 text-left"
            >
              <Link href={step.href}>
                <span
                  className={cn(
                    'mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border',
                    step.done
                      ? 'border-status-success bg-status-success-bg text-status-success'
                      : 'border-[var(--border)]',
                  )}
                  aria-hidden
                >
                  {step.done && <HugeiconsIcon icon={Tick02Icon} size={12} strokeWidth={1.5} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      'block text-[13px] font-medium',
                      step.done && 'text-[var(--muted-foreground)] line-through',
                    )}
                  >
                    {t(`${step.key}.title`)}
                  </span>
                  <span className="block text-xs text-[var(--muted-foreground)]">
                    {step.key === 'team' ? teamHint : t(`${step.key}.hint`)}
                  </span>
                  <span className="sr-only">{step.done ? t('done') : t('todo')}</span>
                </span>
              </Link>
            </Button>
          </li>
        ))}
      </ul>
      <Button
        asChild
        variant="outline"
        size="sm"
        className="mt-3 h-auto min-h-9 w-full max-w-full justify-start whitespace-normal py-2 text-left sm:w-auto"
      >
        <a href={WHATSAPP_LINK} target="_blank" rel="noopener noreferrer">
          <HugeiconsIcon icon={WhatsappIcon} size={16} strokeWidth={1.5} aria-hidden />
          {t('help')}
        </a>
      </Button>
    </Card>
  );
}
