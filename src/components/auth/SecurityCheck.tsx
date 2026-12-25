'use client';

import {
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useTranslations } from 'next-intl';
import { Turnstile, type TurnstileInstance } from '@marsidev/react-turnstile';
import type { Ref } from 'react';
import { Button } from '@/components/ui/button';

interface SecurityCheckProps {
  siteKey: string;
  token: string;
  onToken: (token: string) => void;
  /** Pour remettre le controle a zero apres chaque reponse (un jeton ne sert qu'une fois). */
  widgetRef?: Ref<TurnstileInstance | undefined>;
  /** Second controle d'un même formulaire: pas de second message d'etat. */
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
   * Page ouverte dans l'application Atfood: elle ne peut pas etre rechargee,
   * mais la feuille native porte un bouton Reessayer. Les messages le disent.
   */
  native?: boolean;
  /** Id du conteneur du widget: unique par widget quand une page en porte deux. */
  id?: string;
}

/** Cause d'un blocage signale par Cloudflare (le message affiche depend de la cause). */
type Problem = 'error' | 'timeout' | 'unsupported';

/** Au-dela, on dit au visiteur que la verification tarde (reseau lent, bloqueur). */
const SLOW_AFTER_MS = 8000;
/**
 * Le controle est le plus souvent invisible et rapide: "en cours" ne s'affiche
 * qu'apres ce delai, sinon il clignote ou, dans le HTML rendu par le serveur,
 * parait fige en permanence (audit experience client, 2026-12-03).
 */
const PENDING_AFTER_MS = 1500;
/**
 * Sans jeton ni case a cocher au bout de ce delai, on relance le controle UNE
 * fois (turnstile.reset). Au-dela, c'est le bouton Reessayer du visiteur.
 */
const AUTO_RETRY_AFTER_MS = 15000;
/**
 * Case demandee mais jamais cochee: l'iframe peut etre invisible ou bloquee
 * (bloqueur, ecran etroit). Mesure en prod le 19/12: "Cochez la case" restait
 * alors seul, sans recours. Passe ce delai, on propose Reessayer.
 */
const INTERACTIVE_STUCK_AFTER_MS = 30000;

/**
 * Une page de connexion porte deux controles: un seul message et un seul bouton
 * Reessayer a la fois. Parmi les controles en echec, le premier monte est elu
 * afficheur; les autres se taisent (sinon "Cochez la case" s'affichait a cote de
 * "Utilisez le bouton Reessayer", ou deux echecs affichaient deux boutons). Le
 * bouton de l'afficheur relance tous les controles qui n'ont pas de jeton.
 */
interface RegistryEntry {
  seq: number;
  failed: boolean;
  retry: () => void;
}
const registry = new Map<string, RegistryEntry>();
const registryListeners = new Set<() => void>();
let nextSeq = 0;
function publish(key: string, entry: RegistryEntry | null) {
  if (entry) registry.set(key, entry);
  else registry.delete(key);
  registryListeners.forEach((listener) => listener());
}
function subscribeRegistry(listener: () => void) {
  registryListeners.add(listener);
  return () => {
    registryListeners.delete(listener);
  };
}
/** Cle de l'afficheur elu parmi les controles en echec ('' s'il n'y en a aucun). */
function electedKey(): string {
  let best = '';
  let bestSeq = Infinity;
  registry.forEach((entry, key) => {
    if (entry.failed && entry.seq < bestSeq) {
      best = key;
      bestSeq = entry.seq;
    }
  });
  return best;
}
function retryAll() {
  registry.forEach((entry) => entry.retry());
}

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
  id,
}: SecurityCheckProps) {
  const t = useTranslations('auth.form');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [interactive, setInteractive] = useState(false);
  const [slow, setSlow] = useState(false);
  const [pendingShown, setPendingShown] = useState(false);
  const [interactiveStuck, setInteractiveStuck] = useState(false);
  // Incremente a chaque remise a zero du widget: relance les minuteurs.
  const [attempt, setAttempt] = useState(0);
  const innerRef = useRef<TurnstileInstance | undefined>(undefined);
  const interactiveRef = useRef(false);
  const autoRetried = useRef(false);

  // Le composant a besoin de reset() lui-meme, et le parent aussi (jeton a usage unique):
  // on lui expose le meme widget par delegation, jamais une copie perimee.
  useImperativeHandle(
    widgetRef,
    (): TurnstileInstance => ({
      getResponse: () => innerRef.current?.getResponse(),
      getResponsePromise: (timeout, retryEvery) =>
        innerRef.current
          ? innerRef.current.getResponsePromise(timeout, retryEvery)
          : Promise.reject(new Error('Turnstile has not been loaded')),
      reset: () => {
        // Un reset venu du parent (apres un envoi) ouvre un nouveau tour: un reessai auto redevient possible.
        autoRetried.current = false;
        innerRef.current?.reset();
      },
      remove: () => innerRef.current?.remove(),
      render: () => innerRef.current?.render(),
      execute: () => innerRef.current?.execute(),
      isExpired: () => innerRef.current?.isExpired() ?? false,
    }),
    [],
  );

  useEffect(() => {
    if (token) return;
    // Apres une remise a zero, "en cours" ne doit pas reapparaitre d'un coup.
    setPendingShown(false);
    setSlow(false);
    const pendingTimer = setTimeout(() => setPendingShown(true), PENDING_AFTER_MS);
    const slowTimer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    const retryTimer = setTimeout(() => {
      // Un visiteur invite a cocher la case n'est pas relance: on lui casserait sa case.
      if (autoRetried.current || interactiveRef.current) return;
      autoRetried.current = true;
      innerRef.current?.reset();
      setAttempt((n) => n + 1);
    }, AUTO_RETRY_AFTER_MS);
    return () => {
      clearTimeout(pendingTimer);
      clearTimeout(slowTimer);
      clearTimeout(retryTimer);
    };
  }, [token, attempt]);

  useEffect(() => {
    if (!interactive || token) return;
    const stuckTimer = setTimeout(() => setInteractiveStuck(true), INTERACTIVE_STUCK_AFTER_MS);
    return () => {
      clearTimeout(stuckTimer);
      setInteractiveStuck(false);
    };
  }, [interactive, token, attempt]);

  function retry() {
    // Un jeton deja obtenu ne doit pas etre perdu par le reessai d'un autre controle.
    if (token) return;
    autoRetried.current = false;
    interactiveRef.current = false;
    setInteractive(false);
    setProblem(null);
    innerRef.current?.reset();
    setAttempt((n) => n + 1);
  }

  const failed = problem !== null;
  const key = useId();
  const [seq] = useState(() => nextSeq++);
  const retryRef = useRef(retry);
  useEffect(() => {
    retryRef.current = retry;
  });
  useEffect(() => {
    publish(key, { seq, failed, retry: () => retryRef.current() });
    return () => publish(key, null);
  }, [key, seq, failed]);
  const elected = useSyncExternalStore(subscribeRegistry, electedKey, () => '');
  // En echec: seul l'afficheur elu parle. Sinon: on se tait des qu'un echec est affiche ailleurs.
  const speaks = failed ? elected === key : elected === '';
  const suffix = native ? 'Native' : '';
  const message =
    token || !speaks
      ? null
      : problem === 'unsupported'
        ? t('securityCheckUnsupported')
        : problem === 'timeout'
          ? t('securityCheckTimeout')
          : problem === 'error'
            ? t(`securityCheckFailed${suffix}`)
            : interactive
              ? t(interactiveStuck ? 'securityCheckInteractiveStuck' : 'securityCheckInteractive')
              : slow
                ? t(`securityCheckSlow${suffix}`)
                : pendingShown && !invisible
                  ? t('securityCheckPending')
                  : null;
  // Le visiteur de l'application native a Reessayer dans la feuille; un navigateur
  // non pris en charge ne se soigne pas par un nouvel essai.
  const showRetry =
    !token &&
    speaks &&
    !native &&
    problem !== 'unsupported' &&
    (failed || (slow && !interactive) || interactiveStuck);

  return (
    <>
      {(!silent || firstDone || (failed && speaks)) && (
        <>
          <p
            aria-live="polite"
            // Second controle sans rien a dire: hors flux, sinon sa ligne vide apparait au
            // premier jeton et pousse le bas de la page (CLS mesure sur la connexion).
            className={
              silent && !message
                ? 'sr-only'
                : `min-h-[1lh] text-center text-[12px] leading-snug ${failed ? 'text-[var(--destructive)]' : 'text-[var(--muted)]'}`
            }
          >
            {message}
          </p>
          {showRetry && (
            <div className="flex justify-center">
              <Button type="button" variant="outline" size="sm" onClick={retryAll}>
                {t('securityCheckRetry')}
              </Button>
            </div>
          )}
        </>
      )}
      <Turnstile
        ref={innerRef}
        id={id}
        siteKey={siteKey}
        onSuccess={(value) => {
          autoRetried.current = false;
          interactiveRef.current = false;
          setProblem(null);
          setInteractive(false);
          setSlow(false);
          onToken(value);
        }}
        onExpire={() => onToken('')}
        onBeforeInteractive={() => {
          // Cloudflare reaffiche la case (apres un delai ou une erreur): "Cochez" reprend la main.
          setProblem(null);
          interactiveRef.current = true;
          setInteractive(true);
          setSlow(false);
        }}
        onAfterInteractive={() => {
          interactiveRef.current = false;
          setInteractive(false);
        }}
        onError={() => {
          setProblem('error');
          onToken('');
          // true: erreur prise en charge ici (message + Reessayer), pas de simple log.
          return true;
        }}
        onTimeout={() => {
          interactiveRef.current = false;
          setInteractive(false);
          setProblem('timeout');
          onToken('');
        }}
        onUnsupported={() => {
          setProblem('unsupported');
          onToken('');
        }}
        options={{ theme: 'auto', size: 'flexible', appearance: 'interaction-only' }}
      />
    </>
  );
}
