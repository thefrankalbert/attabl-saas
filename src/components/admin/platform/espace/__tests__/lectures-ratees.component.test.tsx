// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { actionGetClientHistory } from '@/app/actions/mobile-money-admin';
import { REVERIFICATION_CODE } from '@/lib/auth/reverification-code';
import messages from '@/messages/fr-FR.json';
import type { Movement } from '@/services/platform-dashboard.service';
import { ComptesDialog } from '../../ComptesDialog';
import { clientsDe } from '../client';
import { Cloche } from '../Coquille';
import { EspaceProvider, type Espace } from '../contexte';
import { ProchainPaiement } from '../FichePeriode';
import { FicheMouvements } from '../FicheMouvements';
import { ListeMouvements } from '../Mouvements';
import { useRaccourciRecherche } from '../Recherche';
import { useHistorique } from '../use-historique';
import { cas, jour, NOW } from './fixtures';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/app/actions/mobile-money-admin', () => ({ actionGetClientHistory: vi.fn() }));
vi.mock('@/app/actions/platform-admin', () => ({}));

afterEach(cleanup);

const espace = (champs: Partial<Espace> = {}): Espace => ({
  now: NOW,
  pending: false,
  aller: vi.fn(),
  ouvrirFiche: vi.fn(),
  onGeste: vi.fn(),
  relire: vi.fn(),
  reverifiable: (fn) => fn(),
  ...champs,
});
const autour = (valeur = espace()) =>
  function Autour({ children }: { children: React.ReactNode }) {
    return (
      <NextIntlClientProvider locale="fr-FR" timeZone="UTC" messages={messages}>
        <EspaceProvider value={valeur}>{children}</EspaceProvider>
      </NextIntlClientProvider>
    );
  };
const montrer = (vue: React.ReactElement, valeur = espace()) =>
  render(vue, { wrapper: autour(valeur) });

describe('une lecture ratee se dit, jamais comme un "rien"', () => {
  it('prochain paiement : illisible, sauf resilie ou rien n est vraiment attendu', () => {
    const { tenant } = cas('impayeOuvert');
    montrer(<ProchainPaiement client={clientsDe([tenant], null, [], new Date(NOW))[0]} />);
    expect(screen.getByRole('alert')).toHaveTextContent("Les échéances n'ont pas pu être lues.");
    expect(screen.queryByText(/Rien n'est attendu/)).toBeNull();
    cleanup();
    const resilie = clientsDe([cas('resilie').tenant], [], [], new Date(NOW))[0];
    montrer(<ProchainPaiement client={resilie} />);
    expect(screen.getByText("Rien n'est attendu.")).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('la cloche dit quelle lecture a rate, et y mene', async () => {
    const valeur = espace();
    montrer(<Cloche comptes={{ echeances: null, paiements: 3 }} />, valeur);
    fireEvent.keyDown(screen.getByRole('button'), { key: 'Enter' });
    expect(await screen.findByText('3 paiements à regarder')).toBeInTheDocument();
    expect(screen.queryByText('Rien ne vous attend')).toBeNull();
    await userEvent.click(screen.getByText("Les échéances n'ont pas pu être lues."));
    expect(valeur.aller).toHaveBeenCalledWith('echeances');
  });

  it('comptes illisibles : aucun nombre annonce', () => {
    const fenetre = (comptes: [] | null) => (
      <ComptesDialog
        tenant={cas('aJour').tenant}
        comptes={comptes}
        pending={false}
        onClose={vi.fn()}
        run={vi.fn()}
        onConfirm={vi.fn()}
      />
    );
    montrer(fenetre(null));
    expect(screen.getByRole('alert')).toHaveTextContent("Les comptes n'ont pas pu être lus.");
    expect(screen.queryByText(/Aucun compte/)).toBeNull();
    cleanup();
    montrer(fenetre([]));
    expect(screen.getAllByText(/Aucun compte/).length).toBeGreaterThan(0);
  });
});

describe('qui a ferme le restaurant', () => {
  const mouvement = (kind: Movement['kind']): Movement => ({
    kind,
    at: jour(-1),
    tenantId: 'a',
    tenantName: 'Resto',
    payment: null,
    keptOpenUntil: null,
    stillClosed: false,
  });

  it('une suppression ne dit jamais "par vous" : le proprietaire ferme aussi lui-meme', () => {
    const vues = (kind: Movement['kind']) => (
      <>
        <ListeMouvements mouvements={[mouvement(kind)]} connus={new Set()} detaille />
        <FicheMouvements mouvements={[mouvement(kind)]} etat={null} />
      </>
    );
    montrer(vues('trashed'));
    expect(document.body).toHaveTextContent('Supprimé');
    expect(document.body).not.toHaveTextContent('par vous');
    cleanup();
    montrer(vues('blocked'));
    expect(document.body).toHaveTextContent('par vous');
  });
});

describe('historique : le code redemande par le serveur', () => {
  it('passe par la meme demande de code que les autres actions', async () => {
    const lu = { payments: [] } as never;
    vi.mocked(actionGetClientHistory)
      .mockResolvedValueOnce({ error: 'code', code: REVERIFICATION_CODE })
      .mockResolvedValueOnce({ history: lu });
    const reverifiable = vi.fn(async (fn: () => Promise<{ code?: string }>) => {
      const premier = await fn();
      return premier.code === REVERIFICATION_CODE ? fn() : premier;
    }) as unknown as Espace['reverifiable'];
    const { result } = renderHook(() => useHistorique('a', NOW), {
      wrapper: autour(espace({ reverifiable })),
    });
    await vi.waitFor(() => expect(result.current).toBe(lu));
  });
});

describe('Cmd+K', () => {
  const frapper = () => act(() => void fireEvent.keyDown(window, { key: 'k', metaKey: true }));

  it('ouvre et ferme la recherche, jamais par-dessus une autre fenetre', () => {
    const { result } = renderHook(() => useRaccourciRecherche());
    const fenetre = document.body.appendChild(document.createElement('div'));
    fenetre.setAttribute('role', 'dialog');
    frapper();
    expect(result.current[0]).toBe(false);
    fenetre.remove();
    frapper();
    expect(result.current[0]).toBe(true);
    frapper();
    expect(result.current[0]).toBe(false);
  });
});
