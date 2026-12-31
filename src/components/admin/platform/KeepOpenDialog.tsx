'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useForm, useWatch } from 'react-hook-form';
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
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  KEEP_OPEN_DAYS,
  KEEP_OPEN_METHODS,
  keepOpenSchema,
  type KeepOpenFormValues,
  type KeepOpenInput,
} from '@/lib/validations/keep-open.schema';
import { actionKeepTenantOpen } from '@/app/actions/platform-admin';
import { cn } from '@/lib/utils';
import { ACCENT, CHOIX, FENETRE } from './espace/morceaux';
import { useFocusReturn } from './use-focus-return';

type Reverifiable = <T extends { code?: string }>(fn: () => Promise<T>) => Promise<T>;

export interface KeepOpenTarget {
  id: string;
  name: string;
  /** Instant du clic: sert a annoncer la date avant d'enregistrer. */
  openedAt: number;
  /** Nombre de fois ou il a deja ete garde ouvert (null si illisible). */
  already: number | null;
  /** Fin actuelle (echeances) : les durees qui ne la depassent pas sont retirees. */
  currentEnd?: string | null;
  /** Deja ferme : la fenetre parle de rouvrir, pas de garder ouvert. */
  closed?: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Les durees qui repoussent la fin actuelle ; la plus longue reste si aucune ne le fait. */
function daysFor(target: KeepOpenTarget | null) {
  const end = target?.currentEnd ? Date.parse(target.currentEnd) : 0;
  const longer = KEEP_OPEN_DAYS.filter((d) => (target?.openedAt ?? 0) + d * DAY_MS > end);
  return longer.length > 0 ? longer : KEEP_OPEN_DAYS.slice(-1);
}

function defaultsFor(target: KeepOpenTarget | null): Partial<KeepOpenFormValues> {
  // Moyen attendu volontairement vide: il doit etre choisi, pas devine.
  const days = daysFor(target);
  return {
    tenantId: target?.id ?? '',
    days: days.includes(15) ? 15 : days[0],
    method: undefined,
    note: '',
  };
}

/** "Garder ouvert en attendant le paiement": aucune somme, aucune reference. */
export function KeepOpenDialog({
  target,
  onClose,
  reverifiable,
}: {
  target: KeepOpenTarget | null;
  onClose: () => void;
  reverifiable: Reverifiable;
}) {
  const focusReturn = useFocusReturn();
  const t = useTranslations('admin.platform.keepOpen');
  const format = useFormatter();
  const router = useRouter();
  const form = useForm<KeepOpenFormValues, unknown, KeepOpenInput>({
    resolver: zodResolver(keepOpenSchema),
    defaultValues: defaultsFor(target),
  });
  const days = useWatch({ control: form.control, name: 'days' });

  useEffect(() => {
    form.reset(defaultsFor(target));
  }, [target, form]);

  const day = (value: Date) => format.dateTime(value, { dateStyle: 'long' });

  async function onSubmit(values: KeepOpenInput) {
    const res = await reverifiable(() => actionKeepTenantOpen(values)).catch(() => null);
    if (!res?.until) {
      toast.error(res?.error ?? t('genericError'));
      return;
    }
    toast.success(t('done', { date: day(new Date(res.until)) }));
    onClose();
    router.refresh();
  }

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent {...focusReturn} className={cn(FENETRE, 'sm:max-w-lg')}>
        <DialogHeader>
          <DialogTitle>
            {t(target?.closed ? 'reopenTitle' : 'title', { name: target?.name ?? '' })}
          </DialogTitle>
          <DialogDescription>{t(target?.closed ? 'reopenDesc' : 'desc')}</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
            {/* Le restaurant n'a pas de champ visible : son erreur se dit ici. */}
            {form.formState.errors.tenantId && (
              <p role="alert" className="text-sm font-medium text-status-error">
                {form.formState.errors.tenantId.message}
              </p>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="days"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('days')}</FormLabel>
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
                        {daysFor(target).map((d) => (
                          <SelectItem key={d} value={String(d)}>
                            {t('daysOption', { count: d })}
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
                name="method"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('method')}</FormLabel>
                    <Select value={field.value ?? ''} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder={t('methodPlaceholder')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent className={CHOIX}>
                        {KEEP_OPEN_METHODS.map((m) => (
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
            {target && target.already !== 0 && (
              <p className="text-sm text-status-warning">
                {target.already === null
                  ? t('alreadyUnknown')
                  : t('already', { count: target.already })}
              </p>
            )}
            {target?.currentEnd && (
              <p className="text-sm text-app-text-secondary">
                {t(Date.parse(target.currentEnd) > target.openedAt ? 'currentEnd' : 'endedSince', {
                  date: day(new Date(target.currentEnd)),
                })}
              </p>
            )}
            {target && (
              <p className="text-sm" aria-live="polite">
                {t('until', { date: day(new Date(target.openedAt + Number(days) * DAY_MS)) })}
              </p>
            )}
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" className="min-h-[44px]" onClick={onClose}>
                {t('cancel')}
              </Button>
              <Button
                type="submit"
                className={cn(ACCENT, 'min-h-[44px]')}
                disabled={form.formState.isSubmitting}
              >
                {form.formState.isSubmitting
                  ? t('saving')
                  : t(target?.closed ? 'reopenSubmit' : 'submit')}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
