// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { actionKeepTenantOpen } from '@/app/actions/platform-admin';
import type { DueDate } from '@/lib/billing/due-dates';
import messages from '@/messages/fr-FR.json';
import type { CronHeartbeat } from '@/services/platform-settings.service';
import { DueDatesPanel } from '../../due-dates/DueDatesPanel';
import { KeepOpenDialog, type KeepOpenTarget } from '../../KeepOpenDialog';
import { ATraiter } from '../ATraiter';
import { aTraiter, clientsDe } from '../client';
import { EspaceProvider, type Espace } from '../contexte';
import { PageReglages } from '../PageReglages';
import { Recherche } from '../Recherche';
import { cas, CAS, NOW, restaurant } from './fixtures';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/app/actions/platform-admin', () => ({
  actionKeepTenantOpen: vi.fn(),
  actionUpdateSupportContact: vi.fn(),
}));
vi.mock('@/app/actions/mobile-money-admin', () => ({}));

beforeEach(() => vi.mocked(actionKeepTenantOpen).mockReset());
afterEach(cleanup);

const montrer = (vue: React.ReactElement, champs: Partial<Espace> = {}) => {
  const espace: Espace = {
    now: NOW,
    pending: false,
    aller: vi.fn(),
    ouvrirFiche: vi.fn(),
    onGeste: vi.fn(),
    relire: vi.fn(),
    reverifiable: (fn) => fn(),
    ...champs,
  };
  render(
    <NextIntlClientProvider locale="fr-FR" timeZone="UTC" messages={messages}>
      <EspaceProvider value={espace}>{vue}</EspaceProvider>
    </NextIntlClientProvider>,
  );
  return espace;
};

describe('Cmd+K cherche comme la page Clients', () => {
  const clients = clientsDe(
    [
      restaurant({ id: 'k', name: 'Le Karité', slug: 'le-karite' }),
      restaurant({ id: 'p', name: 'Palais des Rives', slug: 'palais-rives' }),
    ],
    [],
    [],
    new Date(NOW),
  );
  const chercher = async (texte: string) => {
    const espace = montrer(<Recherche clients={clients} open onOpenChange={vi.fn()} />);
    await userEvent.type(screen.getByRole('combobox'), texte);
    const noms = screen.queryAllByRole('option').map((o) => o.textContent);
    await userEvent.keyboard('{Enter}');
    return { espace, noms };
  };

  it.each(['zzz', 'paris'])('"%s" : aucun resultat, et Entree n ouvre rien', async (texte) => {
    const { espace, noms } = await chercher(texte);
    expect(noms).toEqual([]);
    expect(screen.getByText(messages.admin.platform.espace.recherche.rien)).toBeInTheDocument();
    expect(espace.ouvrirFiche).not.toHaveBeenCalled();
  });

  it('"karite" : sans accent, un seul client, et Entree l ouvre', async () => {
    const { espace, noms } = await chercher('karite');
    expect(noms).toHaveLength(1);
    expect(noms[0]).toContain('Le Karité');
    expect(espace.ouvrirFiche).toHaveBeenCalledWith('k');
  });
});

describe('garder ouvert, rouvrir', () => {
  const ID = '00000000-0000-4000-8000-000000000001';
  const ouvrir = (champs: Partial<KeepOpenTarget> = {}) =>
    montrer(
      <KeepOpenDialog
        target={{ id: ID, name: 'Chez Awa', openedAt: NOW, already: 0, ...champs }}
        onClose={vi.fn()}
        reverifiable={(fn) => fn()}
      />,
    );
  const envoyer = async (bouton: string) => {
    await userEvent.click(screen.getAllByRole('combobox')[1]);
    await userEvent.click(await screen.findByRole('option', { name: /virement/i }));
    await userEvent.click(screen.getByRole('button', { name: bouton }));
  };

  it('un restaurant ferme se rouvre : titre, texte et bouton le disent', async () => {
    vi.mocked(actionKeepTenantOpen).mockResolvedValue({ until: '2027-01-15T00:00:00Z' });
    ouvrir({ closed: true });
    expect(screen.getByRole('heading', { name: 'Rouvrir Chez Awa' })).toBeInTheDocument();
    expect(screen.getByText(/Le restaurant est fermé\. Il rouvre tout de suite/)).toBeVisible();
    await envoyer('Rouvrir');
    await waitFor(() =>
      expect(actionKeepTenantOpen).toHaveBeenCalledWith(expect.objectContaining({ tenantId: ID })),
    );
    cleanup();
    ouvrir();
    expect(screen.queryByText(/Le restaurant est fermé/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Garder ouvert' })).toBeInTheDocument();
  });

  it('une erreur sur le restaurant, champ invisible, se lit a l ecran', async () => {
    ouvrir({ id: 'pas-un-identifiant' });
    await envoyer('Garder ouvert');
    expect(await screen.findByRole('alert')).not.toBeEmptyDOMElement();
    expect(actionKeepTenantOpen).not.toHaveBeenCalled();
  });
});

describe('Echeances parle comme la page Clients', () => {
  const tous = Object.keys(CAS).map(cas);
  const clients = clientsDe(
    tous.map((c) => c.tenant),
    tous.map((c) => c.due).filter((d): d is DueDate => d !== null),
    [],
    new Date(NOW),
  );

  it('meme nombre a traiter que la vue d ensemble, meme etat sur chaque ligne', () => {
    montrer(<DueDatesPanel clients={clients} emailReady />);
    const attendus = aTraiter(clients);
    expect(attendus.length).toBeGreaterThan(0);
    expect(
      screen.getByText(new RegExp(`^${attendus.length} à traiter aujourd'hui`)),
    ).toBeInTheDocument();
    for (const c of attendus) {
      const ligne = screen.getByRole('heading', { name: c.nom, level: 4 }).closest('li')!;
      expect(
        within(ligne).getAllByText(messages.admin.platform.espace.etats[c.etat]).length,
      ).toBeGreaterThan(0);
    }
  });

  it('le total a suivre se tait quand il repete le nombre a traiter', () => {
    const urgents = aTraiter(clients);
    montrer(<DueDatesPanel clients={urgents} emailReady />);
    expect(screen.queryByText(/à suivre en tout/)).toBeNull();
    cleanup();
    montrer(<DueDatesPanel clients={clients} emailReady />);
    expect(screen.getByText(/à traiter aujourd'hui, \d+ à suivre en tout$/)).toBeInTheDocument();
  });
});

describe('A traiter, sur la vue d ensemble', () => {
  it('un essai fini : "Rouvrir", le mot de la maquette, partout', () => {
    const { tenant, due } = cas('essaiFini');
    const clients = clientsDe([tenant], [due!], [], new Date(NOW));
    montrer(<ATraiter clients={clients} lus />);
    expect(screen.getByRole('button', { name: 'Rouvrir : essaiFini' })).toHaveTextContent(
      /^Rouvrir$/,
    );
  });
});

describe('Reglages : les taches en dernier, sauf en panne', () => {
  const tache = (needsAttention: boolean) =>
    ({
      job: 'reminders',
      schedule: '*/5 * * * *',
      lastRunAt: '2026-12-31T00:00:00Z',
      lastStatus: 'ok',
      lastDurationMs: 10,
      needsAttention,
    }) as unknown as CronHeartbeat;
  const titres = (heartbeats: CronHeartbeat[], morningSummaryReady = true) => {
    montrer(
      <PageReglages
        heartbeats={heartbeats}
        supportPhone=""
        morningSummaryReady={morningSummaryReady}
        reminderStats={[]}
        corbeille={[]}
        run={vi.fn()}
      />,
    );
    return screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
  };
  const { cronTitle } = messages.admin.platform.settings;

  it('tout tourne : en dernier. Une panne ou une lecture ratee : en premier', () => {
    expect(titres([tache(false)]).at(-1)).toBe(cronTitle);
    cleanup();
    expect(titres([tache(false), tache(true)])[0]).toBe(cronTitle);
    cleanup();
    expect(titres([])[0]).toBe(cronTitle);
    cleanup();
    // Le resume du matin ne part pas : une panne aussi.
    expect(titres([tache(false)], false)[0]).toBe(cronTitle);
  });
});
