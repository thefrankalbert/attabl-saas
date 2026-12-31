'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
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
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  CLIENT_COUNTRIES,
  CLIENT_CURRENCIES,
  CLIENT_PLANS,
  createClientSchema,
  defaultCurrencyFor,
  type CreateClientFormValues,
  type CreateClientInput,
} from '@/lib/validations/platform-client.schema';
import { actionCreateClient } from '@/app/actions/platform-admin';
import { cn } from '@/lib/utils';
import { ActivationLinkPanel, type ActivationLinkOutcome } from './ActivationLinkPanel';
import { ACCENT, CHOIX, FENETRE } from './espace/morceaux';
import { useFocusReturn } from './use-focus-return';

type Reverifiable = <T extends { code?: string }>(fn: () => Promise<T>) => Promise<T>;

const DEFAULTS: CreateClientFormValues = {
  restaurantName: '',
  ownerName: '',
  email: '',
  phone: '',
  country: 'Burkina Faso',
  city: '',
  currency: 'XOF',
  plan: 'starter',
};

const PLAN_LABELS: Record<(typeof CLIENT_PLANS)[number], string> = {
  starter: 'Starter',
  pro: 'Pro',
  business: 'Business',
};

/**
 * "Creer un client" (console super admin): le compte du gerant est cree sans
 * mot de passe, le gerant recoit un lien d'activation. Apres la creation, le
 * dialogue montre si l'e-mail est parti et propose WhatsApp.
 */
export function CreateClientDialog({
  open,
  onOpenChange,
  reverifiable,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reverifiable: Reverifiable;
}) {
  const focusReturn = useFocusReturn();
  const t = useTranslations('admin.platform.createClient');
  const router = useRouter();
  const [outcome, setOutcome] = useState<ActivationLinkOutcome | null>(null);
  const form = useForm<CreateClientFormValues, unknown, CreateClientInput>({
    resolver: zodResolver(createClientSchema),
    defaultValues: DEFAULTS,
  });

  function close(next: boolean) {
    if (!next) {
      form.reset(DEFAULTS);
      setOutcome(null);
    }
    onOpenChange(next);
  }

  async function onSubmit(values: CreateClientInput) {
    const res = await reverifiable(() => actionCreateClient(values)).catch(() => null);
    if (!res?.success) {
      form.setError('root', { message: res?.error ?? t('genericError') });
      return;
    }
    setOutcome({
      restaurantName: values.restaurantName,
      ownerName: values.ownerName,
      emailDelivered: res.emailDelivered ?? false,
      activationUrl: res.activationUrl ?? null,
      frozen: res.frozen,
      prefillSaved: res.prefillSaved,
      auditSaved: res.auditSaved,
    });
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent {...focusReturn} className={cn(FENETRE, 'sm:max-w-lg')}>
        <DialogHeader>
          <DialogTitle>{outcome ? t('doneTitle') : t('title')}</DialogTitle>
          <DialogDescription>{outcome ? t('doneDesc') : t('desc')}</DialogDescription>
        </DialogHeader>

        {outcome ? (
          <>
            <ActivationLinkPanel outcome={outcome} />
            <DialogFooter>
              <Button className={cn(ACCENT, 'min-h-[44px]')} onClick={() => close(false)}>
                {t('close')}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
              {form.formState.errors.root && (
                <Alert variant="destructive">
                  <AlertDescription className="text-sm">
                    {form.formState.errors.root.message}
                  </AlertDescription>
                </Alert>
              )}
              <FormField
                control={form.control}
                name="restaurantName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('restaurantName')}</FormLabel>
                    <FormControl>
                      <Input autoComplete="off" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="ownerName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('ownerName')}</FormLabel>
                    <FormControl>
                      <Input autoComplete="off" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('email')}</FormLabel>
                      <FormControl>
                        <Input type="email" autoComplete="off" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="phone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('phone')}</FormLabel>
                      <FormControl>
                        <Input type="tel" autoComplete="off" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="country"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('country')}</FormLabel>
                      <Select
                        value={field.value}
                        onValueChange={(value) => {
                          field.onChange(value);
                          form.setValue('currency', defaultCurrencyFor(value));
                        }}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent
                          className={cn(
                            CHOIX,
                            'max-h-[var(--radix-select-content-available-height)]',
                          )}
                        >
                          {CLIENT_COUNTRIES.map((c) => (
                            <SelectItem key={c.name} value={c.name}>
                              {c.name}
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
                  name="city"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('city')}</FormLabel>
                      <FormControl>
                        <Input autoComplete="off" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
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
                          {CLIENT_CURRENCIES.map((c) => (
                            <SelectItem key={c} value={c}>
                              {t(`currencies.${c}`)}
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
                  name="plan"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('plan')}</FormLabel>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent className={CHOIX}>
                          {CLIENT_PLANS.map((p) => (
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
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-[44px]"
                  onClick={() => close(false)}
                >
                  {t('cancel')}
                </Button>
                <Button
                  type="submit"
                  className={cn(ACCENT, 'min-h-[44px]')}
                  disabled={form.formState.isSubmitting}
                >
                  {form.formState.isSubmitting ? t('working') : t('submit')}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  );
}
