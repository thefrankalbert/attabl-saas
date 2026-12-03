import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Check, MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { WHATSAPP_LINK } from '@/components/marketing/home/whatsapp';
import { cn } from '@/lib/utils';

export interface FirstStepsState {
  /** Un client a deja commande depuis un QR (commande sans caissier ni serveur). */
  qr: boolean;
  /** Au moins un autre membre que le proprietaire. */
  team: boolean;
  /** Au moins une commande payee. */
  sale: boolean;
}

interface FirstStepsChecklistProps {
  state: FirstStepsState;
  adminBase: string;
}

/**
 * "Premiers pas" du restaurateur: trois gestes, coches d'apres les donnees
 * reelles du restaurant (jamais d'une case cliquee). Disparait des que les trois
 * sont faits.
 */
export function FirstStepsChecklist({ state, adminBase }: FirstStepsChecklistProps) {
  const t = useTranslations('admin.firstStepsChecklist');
  const steps = [
    { key: 'qr', done: state.qr, href: `${adminBase}/qr-codes` },
    { key: 'team', done: state.team, href: `${adminBase}/users` },
    { key: 'sale', done: state.sale, href: `${adminBase}/pos` },
  ] as const;
  if (steps.every((s) => s.done)) return null;

  return (
    <section
      aria-labelledby="first-steps-title"
      className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 sm:p-5"
    >
      <h2 id="first-steps-title" className="text-sm font-semibold text-[var(--foreground)]">
        {t('title')}
      </h2>
      <ul className="mt-3 grid gap-2 md:grid-cols-3">
        {steps.map((step) => (
          <li key={step.key}>
            <Button
              asChild
              variant="ghost"
              className="h-auto min-h-[56px] w-full items-start justify-start gap-3 whitespace-normal rounded-lg border border-[var(--border)] p-3 text-left"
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
                  {step.done && <Check className="size-3" strokeWidth={3} />}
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
                    {t(`${step.key}.hint`)}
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
        className="mt-3 h-auto min-h-9 whitespace-normal text-left"
      >
        <a href={WHATSAPP_LINK} target="_blank" rel="noopener noreferrer">
          <MessageCircle className="size-4" aria-hidden />
          {t('help')}
        </a>
      </Button>
    </section>
  );
}
