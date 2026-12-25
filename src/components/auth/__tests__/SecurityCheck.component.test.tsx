// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { TurnstileInstance } from '@marsidev/react-turnstile';
import fr from '@/messages/fr-FR.json';

// Audit d'equipe du 2026-11-27 (onboarding C4): bouton grise sans explication,
// et aucun message si le controle anti-robot echoue.

interface WidgetProps {
  id?: string;
  ref?: { current: unknown };
  onError: () => void;
  onBeforeInteractive: () => void;
  onAfterInteractive: () => void;
  onTimeout: () => void;
  onUnsupported: () => void;
  onSuccess: (token: string) => void;
  onExpire: () => void;
}
const turnstile = vi.hoisted(() => ({
  props: null as null | WidgetProps,
  byId: {} as Record<string, WidgetProps>,
  reset: vi.fn(),
  refNulls: 0,
}));
vi.mock('@marsidev/react-turnstile', async () => {
  const { useEffect } = await import('react');
  return {
    Turnstile: (props: WidgetProps) => {
      turnstile.props = props;
      if (props.id) turnstile.byId[props.id] = props;
      useEffect(() => {
        const handle = props.ref;
        if (handle) handle.current = { reset: turnstile.reset };
        return () => {
          turnstile.refNulls += 1;
          if (handle) handle.current = undefined;
        };
      }, [props.ref]);
      return null;
    },
  };
});

import { SecurityCheck } from '../SecurityCheck';

function wrap(token: string): void {
  render(
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      <SecurityCheck siteKey="k" token={token} onToken={vi.fn()} />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  vi.useRealTimers();
  turnstile.reset.mockClear();
});

describe('SecurityCheck', () => {
  it('explique pourquoi le bouton attend, mais pas tout de suite', () => {
    vi.useFakeTimers();
    wrap('');
    expect(screen.queryByText(fr.auth.form.securityCheckPending)).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1500));
    expect(screen.getByText(fr.auth.form.securityCheckPending)).toBeInTheDocument();
  });

  it('controle abouti apres le delai: le message disparait', () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <NextIntlClientProvider locale="fr-FR" messages={fr}>
        <SecurityCheck siteKey="k" token="" onToken={vi.fn()} />
      </NextIntlClientProvider>,
    );
    act(() => vi.advanceTimersByTime(1500));
    rerender(
      <NextIntlClientProvider locale="fr-FR" messages={fr}>
        <SecurityCheck siteKey="k" token="ok" onToken={vi.fn()} />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByText(fr.auth.form.securityCheckPending)).not.toBeInTheDocument();
  });

  it('previent si la verification tarde', () => {
    vi.useFakeTimers();
    wrap('');
    act(() => vi.advanceTimersByTime(8000));
    expect(screen.getByText(fr.auth.form.securityCheckSlow)).toBeInTheDocument();
  });

  it('signale l echec du controle', () => {
    wrap('');
    act(() => turnstile.props?.onError());
    expect(screen.getByText(fr.auth.form.securityCheckFailed)).toBeInTheDocument();
  });

  it('controle reussi: aucun message (temoin)', () => {
    wrap('jeton-ok');
    expect(screen.queryByText(fr.auth.form.securityCheckPending)).not.toBeInTheDocument();
  });

  it('cle invisible: jamais de message "en cours", meme apres le delai (temoin: cle normale le montre)', () => {
    vi.useFakeTimers();
    render(
      <NextIntlClientProvider locale="fr-FR" messages={fr}>
        <SecurityCheck siteKey="k" token="" onToken={vi.fn()} invisible />
      </NextIntlClientProvider>,
    );
    act(() => vi.advanceTimersByTime(1500));
    expect(screen.queryByText(fr.auth.form.securityCheckPending)).not.toBeInTheDocument();
  });

  it('cle invisible en echec: message clair, meme en mode silencieux avant le premier controle', () => {
    render(
      <NextIntlClientProvider locale="fr-FR" messages={fr}>
        <SecurityCheck siteKey="k" token="" onToken={vi.fn()} invisible silent />
      </NextIntlClientProvider>,
    );
    act(() => turnstile.props?.onError());
    expect(screen.getByText(fr.auth.form.securityCheckFailed)).toBeInTheDocument();
  });

  it("sans cle invisible, un controle silencieux en echec reste visible (jamais d'echec muet)", () => {
    render(
      <NextIntlClientProvider locale="fr-FR" messages={fr}>
        <SecurityCheck siteKey="k" token="" onToken={vi.fn()} silent />
      </NextIntlClientProvider>,
    );
    act(() => turnstile.props?.onError());
    expect(screen.getByText(fr.auth.form.securityCheckFailed)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: fr.auth.form.securityCheckRetry }),
    ).toBeInTheDocument();
  });

  it('second controle muet: sa ligne vide ne prend aucune place (temoin: le premier la reserve)', () => {
    const { container } = render(
      <NextIntlClientProvider locale="fr-FR" messages={fr}>
        <SecurityCheck siteKey="k" token="a" onToken={vi.fn()} />
        <SecurityCheck siteKey="k" token="b" onToken={vi.fn()} silent firstDone />
      </NextIntlClientProvider>,
    );
    const [first, second] = container.querySelectorAll('p[aria-live]');
    expect(first).toHaveClass('min-h-[1lh]');
    expect(second).toHaveClass('sr-only');
    expect(second).not.toHaveClass('min-h-[1lh]');
  });

  describe('interaction demandee, reessai et nettoyage', () => {
    const f = fr.auth.form;

    it('Cloudflare demande de cocher la case: message "Cochez" a la place du message de lenteur', () => {
      vi.useFakeTimers();
      wrap('');
      act(() => turnstile.props?.onBeforeInteractive());
      act(() => vi.advanceTimersByTime(8000));
      expect(screen.getByText(f.securityCheckInteractive)).toBeInTheDocument();
      expect(screen.queryByText(f.securityCheckSlow)).not.toBeInTheDocument();
    });

    it('temoin negatif: sans interaction demandee, la lenteur est annoncee et jamais "Cochez"', () => {
      vi.useFakeTimers();
      wrap('');
      act(() => vi.advanceTimersByTime(8000));
      expect(screen.getByText(f.securityCheckSlow)).toBeInTheDocument();
      expect(screen.queryByText(f.securityCheckInteractive)).not.toBeInTheDocument();
    });

    it('case cochee (apres interaction): le message "Cochez" disparait', () => {
      wrap('');
      act(() => turnstile.props?.onBeforeInteractive());
      act(() => turnstile.props?.onAfterInteractive());
      expect(screen.queryByText(f.securityCheckInteractive)).not.toBeInTheDocument();
    });

    it('un seul reessai automatique (reset) vers 15 s, jamais deux', () => {
      vi.useFakeTimers();
      wrap('');
      act(() => vi.advanceTimersByTime(14000));
      expect(turnstile.reset).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(1000));
      expect(turnstile.reset).toHaveBeenCalledTimes(1);
      act(() => vi.advanceTimersByTime(120000));
      expect(turnstile.reset).toHaveBeenCalledTimes(1);
    });

    it('temoin negatif: pas de reessai automatique si le jeton est obtenu', () => {
      vi.useFakeTimers();
      wrap('jeton-ok');
      act(() => vi.advanceTimersByTime(60000));
      expect(turnstile.reset).not.toHaveBeenCalled();
    });

    it('case demandee mais jamais cochee (iframe invisible ou bloquee): Reessayer apres 30 s', () => {
      // Mesure en prod le 19/12: "Cochez la case" restait seul, sans aucun recours,
      // quand la case n'apparaissait pas (iframe bloquee par un bloqueur, ecran etroit).
      vi.useFakeTimers();
      wrap('');
      act(() => turnstile.props?.onBeforeInteractive());
      act(() => vi.advanceTimersByTime(29000));
      expect(screen.queryByRole('button', { name: f.securityCheckRetry })).not.toBeInTheDocument();
      act(() => vi.advanceTimersByTime(1000));
      expect(screen.getByText(f.securityCheckInteractiveStuck)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: f.securityCheckRetry }));
      expect(turnstile.reset).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(f.securityCheckInteractiveStuck)).not.toBeInTheDocument();
    });

    it('temoin negatif: case cochee avant 30 s, ni message de secours ni Reessayer', () => {
      vi.useFakeTimers();
      wrap('');
      act(() => turnstile.props?.onBeforeInteractive());
      act(() => vi.advanceTimersByTime(10000));
      act(() => turnstile.props?.onAfterInteractive());
      act(() => vi.advanceTimersByTime(60000));
      expect(screen.queryByText(f.securityCheckInteractiveStuck)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: f.securityCheckRetry })).not.toBeInTheDocument();
    });

    it('temoin negatif: pas de reessai automatique pendant que la case attend un clic', () => {
      vi.useFakeTimers();
      wrap('');
      act(() => turnstile.props?.onBeforeInteractive());
      act(() => vi.advanceTimersByTime(60000));
      expect(turnstile.reset).not.toHaveBeenCalled();
    });

    it('le bouton Reessayer apparait quand ca tarde et relance le controle', () => {
      vi.useFakeTimers();
      wrap('');
      expect(screen.queryByRole('button', { name: f.securityCheckRetry })).not.toBeInTheDocument();
      act(() => vi.advanceTimersByTime(8000));
      fireEvent.click(screen.getByRole('button', { name: f.securityCheckRetry }));
      expect(turnstile.reset).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(f.securityCheckSlow)).not.toBeInTheDocument();
    });

    it('apres une erreur, Reessayer efface le message rouge et relance', () => {
      wrap('');
      act(() => turnstile.props?.onError());
      expect(screen.getByText(f.securityCheckFailed)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: f.securityCheckRetry }));
      expect(turnstile.reset).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(f.securityCheckFailed)).not.toBeInTheDocument();
    });

    it('delai depasse (timeout): message clair et bouton Reessayer', () => {
      wrap('');
      act(() => turnstile.props?.onTimeout());
      expect(screen.getByText(f.securityCheckTimeout)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: f.securityCheckRetry })).toBeInTheDocument();
    });

    it('navigateur non pris en charge: message clair, sans bouton Reessayer', () => {
      wrap('');
      act(() => turnstile.props?.onUnsupported());
      expect(screen.getByText(f.securityCheckUnsupported)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: f.securityCheckRetry })).not.toBeInTheDocument();
    });

    it('application native: la feuille porte deja Reessayer, pas de second bouton', () => {
      render(
        <NextIntlClientProvider locale="fr-FR" messages={fr}>
          <SecurityCheck siteKey="k" token="" onToken={vi.fn()} native />
        </NextIntlClientProvider>,
      );
      act(() => turnstile.props?.onError());
      expect(screen.getByText(f.securityCheckFailedNative)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: f.securityCheckRetry })).not.toBeInTheDocument();
    });

    it('chaque widget recoit son id', () => {
      render(
        <NextIntlClientProvider locale="fr-FR" messages={fr}>
          <SecurityCheck id="cf-turnstile-app" siteKey="k" token="" onToken={vi.fn()} />
        </NextIntlClientProvider>,
      );
      expect(turnstile.props?.id).toBe('cf-turnstile-app');
    });

    it('nettoyage: aucun minuteur ne survit au demontage (mesure juste apres), reference rendue', () => {
      vi.useFakeTimers();
      const before = turnstile.refNulls;
      const { unmount } = render(
        <NextIntlClientProvider locale="fr-FR" messages={fr}>
          <SecurityCheck siteKey="k" token="" onToken={vi.fn()} />
        </NextIntlClientProvider>,
      );
      act(() => vi.advanceTimersByTime(5000));
      expect(vi.getTimerCount()).toBeGreaterThan(0);
      unmount();
      expect(vi.getTimerCount()).toBe(0);
      expect(turnstile.refNulls).toBeGreaterThan(before);
      act(() => vi.advanceTimersByTime(60000));
      expect(turnstile.reset).not.toHaveBeenCalled();
    });

    it('erreur: le jeton est vide (jamais de jeton perime apres un echec)', () => {
      const onToken = vi.fn();
      render(
        <NextIntlClientProvider locale="fr-FR" messages={fr}>
          <SecurityCheck siteKey="k" token="vieux" onToken={onToken} />
        </NextIntlClientProvider>,
      );
      act(() => turnstile.props?.onError());
      expect(onToken).toHaveBeenCalledWith('');
    });

    it('jeton expire: le jeton est vide', () => {
      const onToken = vi.fn();
      render(
        <NextIntlClientProvider locale="fr-FR" messages={fr}>
          <SecurityCheck siteKey="k" token="vieux" onToken={onToken} />
        </NextIntlClientProvider>,
      );
      act(() => turnstile.props?.onExpire());
      expect(onToken).toHaveBeenCalledWith('');
    });

    it('delai depasse: le jeton est vide', () => {
      const onToken = vi.fn();
      render(
        <NextIntlClientProvider locale="fr-FR" messages={fr}>
          <SecurityCheck siteKey="k" token="vieux" onToken={onToken} />
        </NextIntlClientProvider>,
      );
      act(() => turnstile.props?.onTimeout());
      expect(onToken).toHaveBeenCalledWith('');
    });

    it('navigateur non pris en charge: le jeton est vide', () => {
      const onToken = vi.fn();
      render(
        <NextIntlClientProvider locale="fr-FR" messages={fr}>
          <SecurityCheck siteKey="k" token="vieux" onToken={onToken} />
        </NextIntlClientProvider>,
      );
      act(() => turnstile.props?.onUnsupported());
      expect(onToken).toHaveBeenCalledWith('');
    });

    it('apres un delai depasse, si Cloudflare reaffiche la case, "Cochez" reprend la priorite', () => {
      wrap('');
      act(() => turnstile.props?.onTimeout());
      expect(screen.getByText(f.securityCheckTimeout)).toBeInTheDocument();
      act(() => turnstile.props?.onBeforeInteractive());
      expect(screen.getByText(f.securityCheckInteractive)).toBeInTheDocument();
      expect(screen.queryByText(f.securityCheckTimeout)).not.toBeInTheDocument();
    });

    describe('reset() delegue au parent (jeton a usage unique)', () => {
      function withParentRef() {
        const ref = { current: undefined } as React.RefObject<TurnstileInstance | undefined>;
        render(
          <NextIntlClientProvider locale="fr-FR" messages={fr}>
            <SecurityCheck siteKey="k" token="" onToken={vi.fn()} widgetRef={ref} />
          </NextIntlClientProvider>,
        );
        return ref;
      }

      it('le reset du parent relance le vrai widget', () => {
        const ref = withParentRef();
        act(() => ref.current?.reset());
        expect(turnstile.reset).toHaveBeenCalledTimes(1);
      });

      it('temoin negatif: sans appel du parent, aucun reset', () => {
        const ref = withParentRef();
        expect(ref.current).toBeDefined();
        expect(turnstile.reset).not.toHaveBeenCalled();
      });

      it('echec de connexion: le parent vide le jeton et reset, le jeton suivant debloque', () => {
        const ref = { current: undefined } as React.RefObject<TurnstileInstance | undefined>;
        const ui = (token: string) => (
          <NextIntlClientProvider locale="fr-FR" messages={fr}>
            <SecurityCheck siteKey="k" token={token} onToken={vi.fn()} widgetRef={ref} />
          </NextIntlClientProvider>
        );
        const { rerender } = render(ui('jeton-1'));
        rerender(ui(''));
        act(() => ref.current?.reset());
        expect(turnstile.reset).toHaveBeenCalledTimes(1);
        act(() => turnstile.props?.onSuccess('jeton-2'));
        rerender(ui('jeton-2'));
        expect(screen.queryByText(f.securityCheckPending)).not.toBeInTheDocument();
      });

      it('un reset du parent rearme le reessai automatique', () => {
        vi.useFakeTimers();
        const ref = withParentRef();
        act(() => vi.advanceTimersByTime(15000));
        expect(turnstile.reset).toHaveBeenCalledTimes(1);
        act(() => ref.current?.reset());
        expect(turnstile.reset).toHaveBeenCalledTimes(2);
        act(() => vi.advanceTimersByTime(15000));
        expect(turnstile.reset).toHaveBeenCalledTimes(3);
      });
    });
  });

  describe('un seul message a la fois: "Cochez" et l\'echec ne se montrent jamais ensemble', () => {
    const f = fr.auth.form;
    function pasLesDeux() {
      const cochez = screen.queryByText(f.securityCheckInteractive);
      const echec = screen.queryByText(f.securityCheckFailed);
      expect(cochez !== null && echec !== null).toBe(false);
    }

    it('echec seul: message d\'echec et Reessayer, pas "Cochez"', () => {
      wrap('');
      act(() => turnstile.props?.onError());
      expect(screen.getByText(f.securityCheckFailed)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: f.securityCheckRetry })).toBeInTheDocument();
      pasLesDeux();
    });

    it('interaction seule: "Cochez", sans message d\'echec ni Reessayer', () => {
      wrap('');
      act(() => turnstile.props?.onBeforeInteractive());
      expect(screen.getByText(f.securityCheckInteractive)).toBeInTheDocument();
      expect(screen.queryByText(f.securityCheckFailed)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: f.securityCheckRetry })).not.toBeInTheDocument();
    });

    it("echec pendant une interaction: seul l'echec reste", () => {
      wrap('');
      act(() => turnstile.props?.onBeforeInteractive());
      act(() => turnstile.props?.onError());
      expect(screen.getByText(f.securityCheckFailed)).toBeInTheDocument();
      expect(screen.queryByText(f.securityCheckInteractive)).not.toBeInTheDocument();
    });

    it('interaction redemandee apres un echec: "Cochez" reprend et l\'echec est efface', () => {
      wrap('');
      act(() => turnstile.props?.onError());
      act(() => turnstile.props?.onBeforeInteractive());
      expect(screen.getByText(f.securityCheckInteractive)).toBeInTheDocument();
      expect(screen.queryByText(f.securityCheckFailed)).not.toBeInTheDocument();
    });

    it("deux controles (connexion): l'echec de l'un fait taire le \"Cochez\" de l'autre", () => {
      render(
        <NextIntlClientProvider locale="fr-FR" messages={fr}>
          <SecurityCheck id="premier" siteKey="k" token="" onToken={vi.fn()} />
          <SecurityCheck id="second" siteKey="k" token="" onToken={vi.fn()} invisible silent />
        </NextIntlClientProvider>,
      );
      act(() => turnstile.byId.premier?.onBeforeInteractive());
      expect(screen.getByText(f.securityCheckInteractive)).toBeInTheDocument();
      act(() => turnstile.byId.second?.onError());
      expect(screen.getByText(f.securityCheckFailed)).toBeInTheDocument();
      expect(screen.queryByText(f.securityCheckInteractive)).not.toBeInTheDocument();
      pasLesDeux();
      // L'echec resolu, "Cochez" revient pour le controle qui le demande encore.
      act(() => turnstile.byId.second?.onSuccess('jeton'));
      expect(screen.getByText(f.securityCheckInteractive)).toBeInTheDocument();
    });

    it("deux controles: un seul bouton Reessayer quand l'un echoue et l'autre est lent", () => {
      vi.useFakeTimers();
      render(
        <NextIntlClientProvider locale="fr-FR" messages={fr}>
          <SecurityCheck id="a" siteKey="k" token="" onToken={vi.fn()} />
          <SecurityCheck id="b" siteKey="k" token="" onToken={vi.fn()} />
        </NextIntlClientProvider>,
      );
      act(() => vi.advanceTimersByTime(8000));
      expect(screen.getAllByRole('button', { name: f.securityCheckRetry })).toHaveLength(2);
      act(() => turnstile.byId.a?.onError());
      expect(screen.getAllByRole('button', { name: f.securityCheckRetry })).toHaveLength(1);
      expect(screen.getAllByText(f.securityCheckFailed)).toHaveLength(1);
      expect(screen.queryByText(f.securityCheckSlow)).not.toBeInTheDocument();
    });

    it('deux controles en echec: exactement 1 message et 1 bouton, qui relance les DEUX widgets', () => {
      render(
        <NextIntlClientProvider locale="fr-FR" messages={fr}>
          <SecurityCheck id="a" siteKey="k" token="" onToken={vi.fn()} />
          <SecurityCheck id="b" siteKey="k" token="" onToken={vi.fn()} invisible silent />
        </NextIntlClientProvider>,
      );
      act(() => turnstile.byId.b?.onError());
      act(() => turnstile.byId.a?.onError());
      expect(screen.getAllByText(f.securityCheckFailed)).toHaveLength(1);
      expect(screen.getAllByRole('button', { name: f.securityCheckRetry })).toHaveLength(1);
      turnstile.reset.mockClear();
      fireEvent.click(screen.getByRole('button', { name: f.securityCheckRetry }));
      expect(turnstile.reset).toHaveBeenCalledTimes(2);
      // Relances: plus aucun echec affiche.
      expect(screen.queryByText(f.securityCheckFailed)).not.toBeInTheDocument();
    });

    it("temoin: un seul controle en echec, un seul reset (l'autre garde son jeton)", () => {
      render(
        <NextIntlClientProvider locale="fr-FR" messages={fr}>
          <SecurityCheck id="a" siteKey="k" token="" onToken={vi.fn()} />
          <SecurityCheck id="b" siteKey="k" token="jeton" onToken={vi.fn()} invisible silent />
        </NextIntlClientProvider>,
      );
      act(() => turnstile.byId.a?.onError());
      turnstile.reset.mockClear();
      fireEvent.click(screen.getByRole('button', { name: f.securityCheckRetry }));
      expect(turnstile.reset).toHaveBeenCalledTimes(1);
    });

    it('sans cle invisible, le second controle echoue: l\'echec et Reessayer restent visibles, "Cochez" se tait', () => {
      render(
        <NextIntlClientProvider locale="fr-FR" messages={fr}>
          <SecurityCheck id="a" siteKey="k" token="" onToken={vi.fn()} />
          <SecurityCheck id="b" siteKey="k" token="" onToken={vi.fn()} silent />
        </NextIntlClientProvider>,
      );
      act(() => turnstile.byId.a?.onBeforeInteractive());
      act(() => turnstile.byId.b?.onError());
      expect(screen.getAllByText(f.securityCheckFailed)).toHaveLength(1);
      expect(screen.getAllByRole('button', { name: f.securityCheckRetry })).toHaveLength(1);
      expect(screen.queryByText(f.securityCheckInteractive)).not.toBeInTheDocument();
    });
  });
});
