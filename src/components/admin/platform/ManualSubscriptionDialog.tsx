'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm, useWatch, type DefaultValues } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  MANUAL_CURRENCIES,
  MANUAL_METHODS,
  MANUAL_MONTHS,
  MANUAL_PLANS,
  manualActivationSchema,
  type ManualActivationFormValues,
  type ManualActivationInput,
} from '@/lib/validations/manual-subscription.schema';
import {
  actionGetManualSubscriptionState,
  actionManualActivateSubscription,
} from '@/app/actions/mobile-money-admin';
import type { ManualSubscriptionState } from '@/services/manual-subscription.service';
import {
  expectedManualAmount,
  manualAmountMajor,
  previewManualPeriod,
} from '@/lib/billing/manual-period';
import { proposeReceiptNumber } from '@/lib/billing/receipt-number';
import { cn } from '@/lib/utils';
import { ACCENT, CHOIX, FENETRE } from './espace/morceaux';
import { useFocusReturn } from './use-focus-return';
import type { Reverifiable } from './use-serveur';

const PLAN_LABELS: Record<(typeof MANUAL_PLANS)[number], string> = {
  starter: 'Starter',
  pro: 'Pro',
  business: 'Business',
};

/** La variante `destructive` est noire et blanche ici : rien ne disait l'alerte ni le refus. */
const WARNING = 'border-status-warning bg-status-warning-bg text-status-warning';
const REFUSED = 'border-status-error bg-status-error-bg text-status-error';

export interface ManualSubscriptionTarget {
  id: string;
  name: string;
  currency: string | null;
}

/**
 * Formule du client s'il a deja paye une periode (a la main, Orange Money ou
 * carte), sinon null : la formule notee pendant un essai n'est pas un choix.
 */
function paidPlan(state: ManualSubscriptionState): string | null {
  const hasPaid = state.paidBy !== null || (state.status !== 'trial' && state.periodEnd !== null);
  return hasPaid ? state.plan : null;
}

/**
 * Ni formule ni moyen de paiement choisis d'avance : un client Pro repartait en
 * Starter, et un virement etait note en especes, sans que rien ne le montre.
 */
function defaultsFor(
  target: ManualSubscriptionTarget | null,
): DefaultValues<ManualActivationFormValues> {
  const currency = MANUAL_CURRENCIES.find((c) => c === target?.currency) ?? 'XOF';
  return {
    tenantId: target?.id ?? '',
    plan: undefined,
    months: 1,
    amount: '',
    currency,
    method: undefined,
    reference: '',
    note: '',
  };
}

/**
 * "Abonnement" (console super admin) : enregistrer une periode payee hors
 * Orange Money automatique. Montre l'etat actuel, la fin de periode et
 * l'historique des periodes enregistrees a la main.
 */
export function ManualSubscriptionDialog({
  target,
  onClose,
  reverifiable,
}: {
  target: ManualSubscriptionTarget | null;
  onClose: () => void;
  reverifiable: Reverifiable;
}) {
  const t = useTranslations('admin.platform.manualSubscription');
  const focusReturn = useFocusReturn();
  const tMm = useTranslations('admin.platform.mobileMoney');
  const tDevise = useTranslations('admin.platform.createClient.currencies');
  const format = useFormatter();
  const router = useRouter();
  const [state, setState] = useState<ManualSubscriptionState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Deuxieme etape : les valeurs validees attendent la confirmation.
  const [pending, setPending] = useState<ManualActivationInput | null>(null);
  const [saving, setSaving] = useState(false);
  const form = useForm<ManualActivationFormValues, unknown, ManualActivationInput>({
    resolver: zodResolver(manualActivationSchema),
    defaultValues: defaultsFor(target),
  });

  // Le restaurant n'a pas de champ visible : son erreur se dit au meme endroit.
  const refus = form.formState.errors.root ?? form.formState.errors.tenantId;
  const method = useWatch({ control: form.control, name: 'method' });

  const targetId = target?.id ?? null;
  useEffect(() => {
    if (!targetId) return;
    let cancelled = false;
    setState(null);
    setLoadError(null);
    void reverifiable(() => actionGetManualSubscriptionState(targetId), t('loadError')).then(
      (res) => {
        if (cancelled) return;
        if (res.state) {
          setState(res.state);
          const current = MANUAL_PLANS.find((p) => p === paidPlan(res.state!));
          if (current && !form.getValues('plan')) form.setValue('plan', current);
        } else setLoadError(res.error ?? t('loadError'));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [targetId, reverifiable, t, form]);

  // Numero propose, un seul par ouverture (`target` ne change pas entre-temps).
  // Especes seulement : ailleurs, la vraie reference est ce qui empeche
  // d'enregistrer deux fois le meme paiement.
  const proposed = useRef('');
  useEffect(() => {
    proposed.current = target ? proposeReceiptNumber() : '';
    form.reset(defaultsFor(target));
    setPending(null);
  }, [target, form]);

  function onMethodChange(method: string) {
    const current = form.getValues('reference');
    if (method === 'cash' && current === '') form.setValue('reference', proposed.current);
    if (method !== 'cash' && current === proposed.current) form.setValue('reference', '');
    // Le message d'une verification precedente ne vaut plus pour ce moyen.
    form.clearErrors('reference');
  }

  function date(iso: string | Date | null): string {
    return iso ? format.dateTime(new Date(iso), { dateStyle: 'medium' }) : '-';
  }

  function money(amount: number, currency: string): string {
    return format.number(manualAmountMajor(amount, currency), { style: 'currency', currency });
  }

  function statusLabel(status: string): string {
    return t.has(`statuses.${status}`) ? t(`statuses.${status}`) : status;
  }

  function freezeLabel(reason: string): string {
    return tMm.has(`freezeReasons.${reason}`) ? tMm(`freezeReasons.${reason}`) : reason;
  }

  function planLabel(plan: string): string {
    return plan in PLAN_LABELS ? PLAN_LABELS[plan as keyof typeof PLAN_LABELS] : plan;
  }

  async function onConfirm() {
    if (!pending) return;
    setSaving(true);
    const res = await reverifiable(
      () => actionManualActivateSubscription(pending),
      t('sansReponse'),
    );
    setSaving(false);
    if (!res.success) {
      setPending(null);
      form.setError('root', { message: res.error ?? t('genericError') });
      return;
    }
    toast.success(
      res.alreadyApplied
        ? t('alreadyApplied', { date: date(res.periodEnd ?? null) })
        : t('applied', { date: date(res.periodEnd ?? null) }),
    );
    router.refresh();
    onClose();
  }

  function renderConfirm(values: ManualActivationInput) {
    const period = state
      ? previewManualPeriod(state, values.plan, values.months, new Date())
      : null;
    const previousPlan = state ? paidPlan(state) : null;
    const expected = expectedManualAmount(values.plan, values.months, values.currency);
    const rows: [string, string][] = [
      [
        t('confirmPlan'),
        `${PLAN_LABELS[values.plan]} - ${t('monthsOption', { count: values.months })}`,
      ],
      [
        t('confirmPeriod'),
        period
          ? t('confirmPeriodValue', { start: date(period.start), end: date(period.end) })
          : '-',
      ],
      [t('confirmAmount'), money(values.amount, values.currency)],
      [t('confirmMethod'), t(`methods.${values.method}`)],
      [t('confirmReference'), values.reference],
    ];
    return (
      <section className="flex flex-col gap-4" aria-label={t('confirmTitle')}>
        <h3 className="text-sm font-semibold">{t('confirmTitle')}</h3>
        <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-app-text-secondary">{label}</dt>
              <dd className="break-words font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        {previousPlan && previousPlan !== values.plan && (
          <Alert className={WARNING}>
            <AlertDescription className="text-sm">
              {t('planChange', { from: planLabel(previousPlan), to: PLAN_LABELS[values.plan] })}
            </AlertDescription>
          </Alert>
        )}
        {period?.forgivenSince && (
          <Alert className={WARNING}>
            <AlertDescription className="text-sm">
              {t('waitingForgiven', { date: date(period.forgivenSince) })}
            </AlertDescription>
          </Alert>
        )}
        {expected === null ? (
          <Alert className="border-app-border">
            <AlertDescription className="text-sm">
              {t('priceUnknown', { currency: tDevise(values.currency) })}
            </AlertDescription>
          </Alert>
        ) : expected !== values.amount ? (
          <Alert className={WARNING}>
            <AlertDescription className="text-sm">
              {t('priceWarning', {
                plan: PLAN_LABELS[values.plan],
                expected: money(expected, values.currency),
              })}
            </AlertDescription>
          </Alert>
        ) : null}
        <p className="text-xs text-app-text-secondary">{t('confirmIrreversible')}</p>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            className="min-h-[44px]"
            onClick={() => setPending(null)}
            disabled={saving}
          >
            {t('back')}
          </Button>
          <Button
            type="button"
            className={cn(ACCENT, 'min-h-[44px]')}
            onClick={onConfirm}
            disabled={saving}
          >
            {saving ? t('saving') : t('confirm')}
          </Button>
        </DialogFooter>
      </section>
    );
  }

  return (
    <Dialog open={target !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent {...focusReturn} className={cn(FENETRE, 'sm:max-w-lg')}>
        <DialogHeader>
          <DialogTitle>{t('title', { name: target?.name ?? '' })}</DialogTitle>
          <DialogDescription>{t('desc')}</DialogDescription>
        </DialogHeader>

        <section className="flex flex-col gap-2 rounded-lg border border-app-border p-3 text-sm">
          {loadError && <p className="text-status-error">{loadError}</p>}
          {!loadError && !state && <p className="text-app-text-secondary">{t('loading')}</p>}
          {state && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-app-text-secondary">{t('currentStatus')}</span>
                <Badge variant="outline">{state.status ? statusLabel(state.status) : '-'}</Badge>
                {state.plan && <Badge variant="secondary">{planLabel(state.plan)}</Badge>}
                {state.paidBy === 'manual' && <Badge variant="outline">{t('paidByManual')}</Badge>}
                {state.paidBy === 'orange_money' && (
                  <Badge variant="outline">{t('paidByOrangeMoney')}</Badge>
                )}
                {state.freezeReason && (
                  <Badge variant="warning">{freezeLabel(state.freezeReason)}</Badge>
                )}
              </div>
              <p>
                <span className="text-app-text-secondary">{t('periodEnd')} </span>
                {date(state.status === 'trial' ? state.trialEndsAt : state.periodEnd)}
              </p>
              {state.hasStripeSubscription && (
                <p className="text-status-warning">{t('stripeWarning')}</p>
              )}
              <div className="flex flex-col gap-1">
                <span className="text-app-text-secondary">{t('history')}</span>
                {state.history.length === 0 ? (
                  <span>{t('historyEmpty')}</span>
                ) : (
                  <ul className="flex flex-col gap-1">
                    {state.history.map((h) => (
                      <li key={h.id} className="break-words text-xs">
                        {t('historyLine', {
                          start: date(h.periodStart),
                          end: date(h.periodEnd),
                          plan: planLabel(h.plan),
                          amount: money(h.amount, h.currency),
                          method: t(`methods.${h.paymentMethod ?? 'other'}`),
                          reference: h.reference,
                        })}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </section>

        {pending ? (
          renderConfirm(pending)
        ) : (
          <Form {...form}>
            <form
              onSubmit={form.handleSubmit((values) => {
                form.clearErrors('root');
                setPending(values);
              })}
              className="flex flex-col gap-4"
            >
              {refus && (
                <Alert className={REFUSED}>
                  <AlertDescription className="text-sm">{refus.message}</AlertDescription>
                </Alert>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="plan"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('plan')}</FormLabel>
                      {/* Radix peut renvoyer '' quand la valeur est posee par le code. */}
                      <Select
                        value={field.value ?? ''}
                        onValueChange={(v) => v && field.onChange(v)}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder={t('choose')} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent className={CHOIX}>
                          {MANUAL_PLANS.map((p) => (
                            <SelectItem key={p} value={p}>
                              {PLAN_LABELS[p]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="months"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('months')}</FormLabel>
                      <Select
                        value={String(field.value)}
                        onValueChange={(v) => field.onChange(Number(v))}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent className={CHOIX}>
                          {MANUAL_MONTHS.map((m) => (
                            <SelectItem key={m} value={String(m)}>
                              {t('monthsOption', { count: m })}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="amount"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('amount')}</FormLabel>
                      <FormControl>
                        <Input
                          inputMode="numeric"
                          autoComplete="off"
                          {...field}
                          value={field.value === undefined ? '' : String(field.value)}
                        />
                      </FormControl>
                      <FormDescription>{t('amountHelp')}</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="currency"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('currency')}</FormLabel>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent className={CHOIX}>
                          {MANUAL_CURRENCIES.map((c) => (
                            <SelectItem key={c} value={c}>
                              {tDevise(c)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="method"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('method')}</FormLabel>
                      <Select
                        value={field.value ?? ''}
                        onValueChange={(m) => {
                          if (!m) return;
                          field.onChange(m);
                          onMethodChange(m);
                        }}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder={t('choose')} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent className={CHOIX}>
                          {MANUAL_METHODS.map((m) => (
                            <SelectItem key={m} value={m}>
                              {t(`methods.${m}`)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="reference"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('reference')}</FormLabel>
                      <FormControl>
                        <Input autoComplete="off" placeholder="RECU-2026-001" {...field} />
                      </FormControl>
                      {method && (
                        <FormDescription>
                          {t(method === 'cash' ? 'referenceHelpCash' : 'referenceHelp')}
                        </FormDescription>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <FormField
                control={form.control}
                name="note"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('note')}</FormLabel>
                    <FormControl>
                      <Textarea rows={2} maxLength={500} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <p className="text-xs text-app-text-secondary">{t('extendRule')}</p>
              <DialogFooter className="gap-2 sm:gap-0">
                <Button type="button" variant="outline" className="min-h-[44px]" onClick={onClose}>
                  {t('cancel')}
                </Button>
                <Button
                  type="submit"
                  className={cn(ACCENT, 'min-h-[44px]')}
                  disabled={form.formState.isSubmitting}
                >
                  {t('submit')}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  );
}
