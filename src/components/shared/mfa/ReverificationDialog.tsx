'use client';

import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { actionVerifyMfaCode } from '@/app/actions/mfa';
import { REVERIFICATION_CODE } from '@/lib/auth/reverification-code';
import { MfaCodeForm } from './MfaCodeForm';

interface ReverificationDialogProps {
  open: boolean;
  /** Appelee avec `true` quand le code est accepte, `false` si l'on annule. */
  onResolve: (verified: boolean) => void;
}

/**
 * Boite de saisie d'un nouveau code TOTP, ouverte quand le serveur repond
 * `reverification_requise` (dernier code trop ancien pour le perimetre
 * plateforme). Reutilise l'action de la page /auth/mfa: un code valide
 * re-horodate la preuve de la session, sans la remplacer.
 */
export function ReverificationDialog({ open, onResolve }: ReverificationDialogProps) {
  const t = useTranslations('mfa');

  const verify = async (code: string): Promise<string | null> => {
    // Reponse perdue : le dire sous le champ, le code se retape.
    const result = await actionVerifyMfaCode({ code }).catch(() => null);
    if (!result) return t('errors.failed');
    if (!result.success) return t(`errors.${result.error}`);
    onResolve(true);
    return null;
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onResolve(false)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('reverificationTitle')}</DialogTitle>
          <DialogDescription>{t('reverificationSub')}</DialogDescription>
        </DialogHeader>
        <MfaCodeForm
          onSubmitCode={verify}
          submitLabel={t('reverificationSubmit')}
          autoFocus
          secondary={
            <Button
              type="button"
              variant="outline"
              onClick={() => onResolve(false)}
              className="min-h-[44px]"
            >
              {t('cancel')}
            </Button>
          }
        />
      </DialogContent>
    </Dialog>
  );
}

/** Resultat d'une action ou d'une requete qui peut demander une reverification. */
interface Reverifiable {
  code?: string;
}

/**
 * `reverifiable(fn)` execute `fn`; si le serveur repond `reverification_requise`,
 * la boite de saisie du code s'ouvre, puis `fn` est REJOUEE une fois le code
 * accepte. Le resultat rendu est celui de la derniere execution (ou le refus
 * d'origine si l'on annule), donc l'appelant garde son traitement habituel.
 * `dialog` est a rendre une fois dans le composant.
 */
export function useReverification(): {
  reverifiable: <T extends Reverifiable>(fn: () => Promise<T>) => Promise<T>;
  dialog: ReactElement;
  /** Vrai tant que la boite est ouverte (les rafraichissements automatiques s'abstiennent). */
  isOpen: boolean;
} {
  const [open, setOpen] = useState(false);
  // Plusieurs appels peuvent attendre la meme boite (vue d'ensemble + graphique).
  const waiters = useRef<Array<(verified: boolean) => void>>([]);

  const reverifiable = useCallback(async <T extends Reverifiable>(fn: () => Promise<T>) => {
    const first = await fn();
    if (first.code !== REVERIFICATION_CODE) return first;
    const verified = await new Promise<boolean>((resolve) => {
      waiters.current.push(resolve);
      setOpen(true);
    });
    return verified ? fn() : first;
  }, []);

  // Au demontage (navigation boite ouverte), les attentes sont resolues a faux:
  // aucune promesse ni fermeture retenue, aucune transition bloquee.
  useEffect(
    () => () => {
      const pending = waiters.current;
      waiters.current = [];
      pending.forEach((resolve) => resolve(false));
    },
    [],
  );

  const onResolve = useCallback((verified: boolean) => {
    setOpen(false);
    const pending = waiters.current;
    waiters.current = [];
    pending.forEach((resolve) => resolve(verified));
  }, []);

  return {
    reverifiable,
    dialog: <ReverificationDialog open={open} onResolve={onResolve} />,
    isOpen: open,
  };
}
