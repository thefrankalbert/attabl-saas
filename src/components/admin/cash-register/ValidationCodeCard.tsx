'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import { Key01Icon, Loading03Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/components/ui/use-toast';
import { actionDefineMyCode } from '@/app/actions/manager-code';
import { cashKeys, useHasMyCode } from '@/hooks/queries/useCashRegister';

interface ValidationCodeCardProps {
  tenantId: string;
}

const CODE = /^[0-9]{6}$/;

/**
 * "Mon code de validation" (lot 3, F.1) : 6 chiffres, tape par le responsable
 * sur l'appareil d'un employe pour valider UN geste (annuler, offrir,
 * rembourser, coupon). Stocke hache en base, jamais affiche. Un code par
 * restaurant.
 */
export default function ValidationCodeCard({ tenantId }: ValidationCodeCardProps) {
  const t = useTranslations('cashRegister');
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: defined } = useHasMyCode(tenantId, true);
  const [code, setCode] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const mismatch = confirm.length === 6 && code !== confirm;

  const save = async () => {
    if (!CODE.test(code) || code !== confirm) return;
    setBusy(true);
    const res = await actionDefineMyCode(tenantId, code);
    setBusy(false);
    setCode('');
    setConfirm('');
    if (!res.success) {
      toast({ title: t('codeError'), description: res.error, variant: 'destructive' });
      return;
    }
    toast({ title: t('codeSaved') });
    await queryClient.invalidateQueries({ queryKey: cashKeys.code(tenantId) });
  };

  const digits = (raw: string) => raw.replace(/[^0-9]/g, '').slice(0, 6);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <HugeiconsIcon icon={Key01Icon} size={16} strokeWidth={1.5} aria-hidden />
          {t('codeTitle')}
        </CardTitle>
        <CardDescription>{defined ? t('codeDefined') : t('codeUndefined')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <FieldGroup className="gap-3">
            <Field orientation="responsive">
              <FieldContent className="flex-1">
                <FieldLabel htmlFor="my-code">{t('codeNew')}</FieldLabel>
              </FieldContent>
              <div className="flex @md/field-group:w-40! @md/field-group:shrink-0">
                <Input
                  id="my-code"
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(digits(e.target.value))}
                />
              </div>
            </Field>
            <Field orientation="responsive">
              <FieldContent className="flex-1">
                <FieldLabel htmlFor="my-code-confirm">{t('codeConfirm')}</FieldLabel>
              </FieldContent>
              <div className="flex @md/field-group:w-40! @md/field-group:shrink-0">
                <Input
                  id="my-code-confirm"
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={6}
                  value={confirm}
                  onChange={(e) => setConfirm(digits(e.target.value))}
                  aria-invalid={mismatch}
                />
              </div>
            </Field>
            <FieldDescription>{mismatch ? t('codeMismatch') : t('codeHelp')}</FieldDescription>
          </FieldGroup>
          <Button
            type="submit"
            className="min-h-[44px] w-full disabled:opacity-70 sm:w-auto"
            disabled={busy || !CODE.test(code) || code !== confirm}
          >
            {busy && (
              <HugeiconsIcon
                icon={Loading03Icon}
                size={16}
                strokeWidth={1.5}
                className="mr-1.5 animate-spin"
                aria-hidden
              />
            )}
            {defined ? t('codeChange') : t('codeSave')}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
