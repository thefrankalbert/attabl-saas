'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Turnstile, type TurnstileInstance } from '@marsidev/react-turnstile';
import type { Ref } from 'react';

interface SecurityCheckProps {
  siteKey: string;
  token: string;
  onToken: (token: string) => void;
  /** Pour remettre le controle a zero apres chaque reponse (un jeton ne sert qu'une fois). */
  widgetRef?: Ref<TurnstileInstance | undefined>;
  /** Second controle d'un meme formulaire: pas de second message d'etat. */
  silent?: boolean;
  /** Second controle: ne parle que si le premier ne dit deja rien (jeton du premier obtenu). */
  firstDone?: boolean;
  /**
   * Cle de type "Invisible": le controle ne s'affiche jamais. Ni "en cours" ni
   * defi; on ne parle qu'en cas d'echec ou de lenteur, pour qu'un bouton grise
   * ne reste jamais sans explication.
   */
  invisible?: boolean;
  /**
   * Page ouverte dans l'application ATFoods: elle ne peut pas etre rechargee,
   * mais la feuille native porte un bouton Reessayer. Les messages le disent.
   */
  native?: boolean;
}

/** Au-dela, on dit au visiteur que la verification tarde (reseau lent, bloqueur). */
const SLOW_AFTER_MS = 8000;
/**
 * Le controle est le plus souvent invisible et rapide: "en cours" ne s'affiche
 * qu'apres ce delai, sinon il clignote ou, dans le HTML rendu par le serveur,
 * parait fige en permanence (audit experience client, 2026-12-03).
 */
const PENDING_AFTER_MS = 1500;

/**
 * Controle anti-robot (Cloudflare Turnstile) ET son explication.
 *
 * Le bouton d'envoi reste grise tant que le controle n'a pas abouti. Avant, rien
 * ne le disait: un bouton grise sans raison, et pour toujours si le script
 * Cloudflare ne se chargeait pas (audit d'equipe du 2026-11-27, onboarding C4).
 * Le message vit sous le bouton, dans une region `aria-live`.
 */
export function SecurityCheck({
  siteKey,
  token,
  onToken,
  widgetRef,
  silent,
  firstDone,
  invisible,
  native,
}: SecurityCheckProps) {
  const t = useTranslations('auth.form');
  const [failed, setFailed] = useState(false);
  const [slow, setSlow] = useState(false);
  const [pendingShown, setPendingShown] = useState(false);

  useEffect(() => {
    if (token) return;
    // Apres une remise a zero, "en cours" ne doit pas reapparaitre d'un coup.
    setPendingShown(false);
    setSlow(false);
    const pendingTimer = setTimeout(() => setPendingShown(true), PENDING_AFTER_MS);
    const slowTimer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => {
      clearTimeout(pendingTimer);
      clearTimeout(slowTimer);
    };
  }, [token]);

  const message = token
    ? null
    : failed
      ? t(native ? 'securityCheckFailedNative' : 'securityCheckFailed')
      : slow
        ? t(native ? 'securityCheckSlowNative' : 'securityCheckSlow')
        : pendingShown && !invisible
          ? t('securityCheckPending')
          : null;

  return (
    <>
      {(!silent || firstDone || (failed && invisible)) && (
        <p
          aria-live="polite"
          className={`min-h-[1lh] text-center text-[12px] leading-snug ${failed ? 'text-[var(--destructive)]' : 'text-[var(--muted)]'}`}
        >
          {message}
        </p>
      )}
      <Turnstile
        ref={widgetRef}
        siteKey={siteKey}
        onSuccess={(value) => {
          setFailed(false);
          setSlow(false);
          onToken(value);
        }}
        onExpire={() => onToken('')}
        onError={() => {
          setFailed(true);
          onToken('');
        }}
        options={{ theme: 'auto', size: 'flexible', appearance: 'interaction-only' }}
      />
    </>
  );
}
