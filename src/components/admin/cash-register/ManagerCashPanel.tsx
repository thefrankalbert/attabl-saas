'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import { InformationCircleIcon, Loading03Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Item, ItemContent, ItemDescription, ItemMedia } from '@/components/ui/item';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/components/ui/use-toast';
import {
  actionCloseCash,
  actionRequestRecount,
  actionSetDefaultFloat,
} from '@/app/actions/cash-session';
import { cashKeys, useCashPreview, useMyCash } from '@/hooks/queries/useCashRegister';
import { formatCurrencyMinor, toMinorUnits } from '@/lib/utils/money';
import { cn } from '@/lib/utils';
import type { CurrencyCode } from '@/types/admin.types';

interface ManagerCashPanelProps {
  tenantId: string;
  currency: CurrencyCode;
}

const parseMajor = (raw: string): number | null => {
  const n = Number(raw.replace(',', '.'));
  return raw.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : null;
};

/**
 * Le gerant (`cash.close`) : fond par defaut, apercu de la caisse en cours
 * (attendu, compte, ecart, especes arrivees apres le comptage), nouveau
 * comptage a la demande (journalise) et cloture. Rappel du rapprochement
 * mobile money (decision F.4).
 */
export default function ManagerCashPanel({ tenantId, currency }: ManagerCashPanelProps) {
  const t = useTranslations('cashRegister');
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: view } = useMyCash(tenantId, true);
  const session = view?.session ?? null;
  const { data: preview } = useCashPreview(tenantId, session?.id ?? null, true);
  const [defaultFloat, setDefaultFloat] = useState('');
  const [reason, setReason] = useState('');
  const [closeAmount, setCloseAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const fmt = (minor: number) => formatCurrencyMinor(minor, currency);
  const refresh = () => queryClient.invalidateQueries({ queryKey: cashKeys.all(tenantId) });

  const run = async (
    key: string,
    fn: () => Promise<{ success: boolean; error?: string }>,
    done: string,
  ) => {
    setBusy(key);
    const res = await fn();
    setBusy(null);
    if (!res.success) {
      toast({ title: t('actionError'), description: res.error, variant: 'destructive' });
      return false;
    }
    toast({ title: done });
    await refresh();
    return true;
  };

  const saveDefault = async () => {
    const major = parseMajor(defaultFloat);
    if (major === null) return;
    const ok = await run(
      'float',
      async () => {
        const res = await actionSetDefaultFloat(tenantId, toMinorUnits(major, currency));
        return res.success ? res : { success: false, error: res.error };
      },
      t('defaultFloatSaved'),
    );
    if (ok) setDefaultFloat('');
  };

  const recount = async () => {
    if (!session) return;
    const ok = await run(
      'recount',
      async () => {
        const res = await actionRequestRecount(tenantId, session.id, reason);
        return res.success ? res : { success: false, error: res.error };
      },
      t('recountRequested'),
    );
    if (ok) setReason('');
  };

  const close = async () => {
    if (!session) return;
    const major = session.counted ? null : parseMajor(closeAmount);
    if (!session.counted && major === null) return;
    const ok = await run(
      'close',
      async () => {
        const res = await actionCloseCash({
          tenantId,
          sessionId: session.id,
          countedAmount: major === null ? undefined : toMinorUnits(major, currency),
          note: note.trim() || undefined,
        });
        return res.success ? { success: true } : { success: false, error: res.error };
      },
      t('closed'),
    );
    if (ok) {
      setCloseAmount('');
      setNote('');
    }
  };

  const variance = preview?.variance ?? null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('managerTitle')}</CardTitle>
        <CardDescription>{t('managerDesc')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <Item variant="outline" size="sm">
          <ItemMedia>
            <HugeiconsIcon icon={InformationCircleIcon} size={16} strokeWidth={1.5} aria-hidden />
          </ItemMedia>
          <ItemContent>
            <ItemDescription className="line-clamp-none">
              {t('mobileMoneyReminder')}
            </ItemDescription>
          </ItemContent>
        </Item>

        {session && preview && (
          <div className="space-y-3">
            <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
              <Item variant="outline" size="sm" asChild>
                <div>
                  <ItemContent>
                    <dt className="text-xs text-app-text-secondary">{t('expected')}</dt>
                    <dd className="font-mono tabular-nums text-app-text">
                      {preview.expected === null ? '-' : fmt(preview.expected)}
                    </dd>
                  </ItemContent>
                </div>
              </Item>
              <Item variant="outline" size="sm" asChild>
                <div>
                  <ItemContent>
                    <dt className="text-xs text-app-text-secondary">{t('counted')}</dt>
                    <dd className="font-mono tabular-nums text-app-text">
                      {preview.counted === null ? t('notCountedYet') : fmt(preview.counted)}
                    </dd>
                  </ItemContent>
                </div>
              </Item>
              <Item variant="outline" size="sm" asChild>
                <div>
                  <ItemContent>
                    <dt className="text-xs text-app-text-secondary">{t('variance')}</dt>
                    <dd
                      className={cn(
                        'font-mono tabular-nums',
                        variance === null || variance === 0
                          ? 'text-app-text'
                          : variance < 0
                            ? 'text-status-error'
                            : 'text-[var(--warning)]',
                      )}
                    >
                      {variance === null ? '-' : fmt(variance)}
                    </dd>
                  </ItemContent>
                </div>
              </Item>
            </dl>
            {preview.cashAfterCount !== 0 && (
              <p className="text-sm text-[var(--warning)]">
                {t('cashAfterCount', { amount: fmt(preview.cashAfterCount) })}
              </p>
            )}

            {session.counted && (
              <Field>
                <FieldLabel htmlFor="cash-recount-reason">{t('recountLabel')}</FieldLabel>
                <Textarea
                  id="cash-recount-reason"
                  rows={2}
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={t('recountPlaceholder')}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-[44px] w-full sm:w-auto"
                  disabled={busy !== null || reason.trim().length < 3}
                  onClick={() => void recount()}
                >
                  {busy === 'recount' && (
                    <HugeiconsIcon
                      icon={Loading03Icon}
                      size={16}
                      strokeWidth={1.5}
                      className="mr-1.5 animate-spin"
                      aria-hidden
                    />
                  )}
                  {t('recountButton')}
                </Button>
              </Field>
            )}

            <FieldGroup className="gap-3">
              {!session.counted && (
                <Field orientation="responsive">
                  <FieldContent className="flex-1">
                    <FieldLabel htmlFor="cash-close-amount">{t('closeAmountLabel')}</FieldLabel>
                  </FieldContent>
                  <div className="flex @md/field-group:w-40! @md/field-group:shrink-0">
                    <Input
                      id="cash-close-amount"
                      inputMode="decimal"
                      value={closeAmount}
                      onChange={(e) => setCloseAmount(e.target.value)}
                      placeholder={t('countPlaceholder')}
                    />
                  </div>
                </Field>
              )}
              <Field orientation="responsive">
                <FieldContent className="flex-1">
                  <FieldLabel htmlFor="cash-close-note">{t('closeNoteLabel')}</FieldLabel>
                </FieldContent>
                <div className="flex @md/field-group:w-64! @md/field-group:shrink-0">
                  <Input
                    id="cash-close-note"
                    maxLength={500}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </div>
              </Field>
              <Button
                type="button"
                className="min-h-[44px] w-full sm:w-auto"
                disabled={busy !== null || (!session.counted && parseMajor(closeAmount) === null)}
                onClick={() => void close()}
              >
                {busy === 'close' && (
                  <HugeiconsIcon
                    icon={Loading03Icon}
                    size={16}
                    strokeWidth={1.5}
                    className="mr-1.5 animate-spin"
                    aria-hidden
                  />
                )}
                {t('closeButton')}
              </Button>
            </FieldGroup>
          </div>
        )}

        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void saveDefault();
          }}
        >
          <FieldContent>
            <FieldLabel htmlFor="cash-default-float">{t('defaultFloatLabel')}</FieldLabel>
            <FieldDescription>
              {t('defaultFloat', { amount: fmt(view?.defaultFloat ?? 0) })}
            </FieldDescription>
          </FieldContent>
          <div className="flex flex-col gap-2 sm:flex-row lg:flex-col xl:flex-row">
            <Input
              id="cash-default-float"
              inputMode="decimal"
              value={defaultFloat}
              onChange={(e) => setDefaultFloat(e.target.value)}
              placeholder={t('todayFloatPlaceholder')}
            />
            <Button
              type="submit"
              variant="outline"
              className="min-h-[44px] disabled:opacity-70"
              disabled={busy !== null || parseMajor(defaultFloat) === null}
            >
              {busy === 'float' && (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  size={16}
                  strokeWidth={1.5}
                  className="mr-1.5 animate-spin"
                  aria-hidden
                />
              )}
              {t('defaultFloatSave')}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
