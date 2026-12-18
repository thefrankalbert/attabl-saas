'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon, SecurityCheckIcon, WifiOff01Icon } from '@hugeicons/core-free-icons';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field, FieldContent, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { actionListApprovers, actionRequestOverride } from '@/app/actions/manager-code';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import type { ManagerAct } from '@/lib/admin-roles';
import type { Approver } from '@/services/manager-code.service';

export interface ManagerOverrideTarget {
  act: ManagerAct;
  orderId?: string;
  couponId?: string;
  /** Remboursement : montant en unites mineures entieres. */
  amount?: number;
}

interface ManagerCodeDialogProps {
  tenantId: string;
  target: ManagerOverrideTarget | null;
  onAuthorized: (overrideId: string) => void;
  onCancel: () => void;
}

const CODE_PATTERN = /^[0-9]{6}$/;

/**
 * Validation d'un geste par le code d'un responsable (lot 3 des roles).
 *
 * L'employe choisit le responsable present, qui tape son code a 6 chiffres. La
 * base verifie le code, compte les erreurs (5 par employe, 10 par responsable),
 * et rend une autorisation de 2 minutes valable pour CE geste seulement. Le
 * code ne quitte jamais ce champ : il n'est ni stocke ni affiche. Hors ligne,
 * rien ne se valide (decision F.3).
 */
export function ManagerCodeDialog({
  tenantId,
  target,
  onAuthorized,
  onCancel,
}: ManagerCodeDialogProps) {
  const t = useTranslations('managerCode');
  const { isOnline } = useNetworkStatus();
  const [approvers, setApprovers] = useState<Approver[] | null>(null);
  const [approverId, setApproverId] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const act = target?.act;

  useEffect(() => {
    if (!act) return;
    let cancelled = false;
    setApprovers(null);
    setApproverId('');
    setCode('');
    setError('');
    void actionListApprovers(tenantId, act).then((res) => {
      if (cancelled) return;
      if (!res.success) {
        setError(res.error);
        setApprovers([]);
        return;
      }
      setApprovers(res.approvers);
      if (res.approvers.length === 1) setApproverId(res.approvers[0].id);
    });
    return () => {
      cancelled = true;
    };
  }, [tenantId, act]);

  const submit = async () => {
    if (!target) return;
    if (!CODE_PATTERN.test(code)) {
      setError(t('codeFormat'));
      return;
    }
    if (!approverId) {
      setError(t('chooseApprover'));
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await actionRequestOverride({
        tenantId,
        act: target.act,
        approverId,
        code,
        orderId: target.orderId,
        couponId: target.couponId,
        amount: target.amount,
      });
      setCode('');
      if (!res.success) {
        setError(res.error);
        return;
      }
      if (res.result.ok) {
        onAuthorized(res.result.overrideId);
        return;
      }
      setError(t(`refusal_${res.result.reason}`));
    } catch {
      setError(t('networkError'));
    } finally {
      setLoading(false);
    }
  };

  const open = target !== null;
  const actLabel = act ? t(`act_${act}`) : '';

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !loading && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <HugeiconsIcon icon={SecurityCheckIcon} size={16} strokeWidth={1.5} aria-hidden />
            {t('title')}
          </DialogTitle>
          <DialogDescription>{t('description', { act: actLabel })}</DialogDescription>
        </DialogHeader>

        {!isOnline ? (
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <HugeiconsIcon
              icon={WifiOff01Icon}
              size={16}
              strokeWidth={1.5}
              className="mt-0.5 shrink-0"
              aria-hidden
            />
            {t('offline')}
          </p>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <FieldGroup className="mb-6">
              <Field orientation="responsive">
                <FieldContent className="flex-1">
                  <FieldLabel htmlFor="manager-code-approver">{t('approverLabel')}</FieldLabel>
                </FieldContent>
                <div className="flex @md/field-group:w-64! @md/field-group:shrink-0">
                  {approvers === null ? (
                    <p className="text-sm text-muted-foreground">{t('loadingApprovers')}</p>
                  ) : approvers.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('noApprover')}</p>
                  ) : (
                    <Select value={approverId} onValueChange={setApproverId}>
                      <SelectTrigger id="manager-code-approver" className="w-full">
                        <SelectValue placeholder={t('approverPlaceholder')} />
                      </SelectTrigger>
                      <SelectContent>
                        {approvers.map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            {a.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              </Field>
              <Field orientation="responsive">
                <FieldContent className="flex-1">
                  <FieldLabel htmlFor="manager-code-input">{t('codeLabel')}</FieldLabel>
                  <FieldError id="manager-code-error">{error}</FieldError>
                </FieldContent>
                <div className="flex @md/field-group:w-64! @md/field-group:shrink-0">
                  <Input
                    id="manager-code-input"
                    type="password"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                    className="tracking-[0.4em] text-center text-lg"
                    aria-describedby={error ? 'manager-code-error' : undefined}
                  />
                </div>
              </Field>
            </FieldGroup>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                className="min-h-[44px]"
                onClick={onCancel}
                disabled={loading}
              >
                {t('close')}
              </Button>
              <Button
                type="submit"
                className="min-h-[44px]"
                disabled={loading || !approvers || approvers.length === 0}
              >
                {loading && (
                  <HugeiconsIcon
                    icon={Loading03Icon}
                    size={14}
                    strokeWidth={1.5}
                    className="mr-1.5 animate-spin"
                    aria-hidden
                  />
                )}
                {t('validate')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
