// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import RootError from '../error';
import GlobalError from '../global-error';
import TenantError from '../sites/[site]/error';
import AdminError from '../sites/[site]/admin/error';
import OrderError from '../sites/[site]/(storefront)/order-confirmed/error';

const capture = vi.hoisted(() => vi.fn());
vi.mock('@sentry/nextjs', () => ({ captureException: capture }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('next/navigation', () => ({ useParams: () => ({ site: 'resto' }) }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

type Boundary = ComponentType<{ error: Error; reset: () => void }>;
const boundaries: [string, Boundary, string, string][] = [
  ['racine', RootError, 'errorPages.publicErrorTitle', 'errorPages.offlineTitle'],
  ['restaurant', TenantError, 'errorPages.errorTitle', 'errorPages.offlineTitle'],
  ['admin', AdminError, 'errorPages.adminErrorTitle', 'errorPages.offlineTitle'],
  ['commande', OrderError, 'errorPages.orderErrorTitle', 'errorPages.offlineTitle'],
  ['globale', GlobalError, 'Ça a coincé de notre côté.', "Pas de réseau pour l'instant."],
];

describe.each(boundaries)('ecran d erreur %s', (_name, Boundary, onlineTitle, offlineTitle) => {
  const reload = vi.fn();
  const onLine = (value: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value);
  const show = () => render(<Boundary error={new Error('boom')} reset={vi.fn()} />);
  const backOnline = () => window.dispatchEvent(new Event('online'));

  beforeEach(() => {
    capture.mockReset();
    reload.mockReset();
    vi.spyOn(window.location, 'reload').mockImplementation(reload);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('en ligne : meme ecran, envoi a Sentry, aucun rechargement', () => {
    onLine(true);
    show();
    expect(screen.getByText(onlineTitle)).toBeInTheDocument();
    expect(capture).toHaveBeenCalledTimes(1);
    backOnline();
    expect(reload).not.toHaveBeenCalled();
  });

  it('hors ligne : le dit, sans Sentry, recharge au retour, ecoute retiree', () => {
    const network = onLine(false);
    const { unmount } = show();
    expect(screen.getByText(offlineTitle)).toBeInTheDocument();
    expect(screen.queryByText(onlineTitle)).toBeNull();
    expect(capture).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    network.mockReturnValue(true);
    backOnline();
    expect(reload).toHaveBeenCalledTimes(1);
    unmount();
    backOnline();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('hors ligne, une fenetre ouverte a cote : la saisie n est pas perdue', () => {
    onLine(false);
    show();
    const dialog = document.body.appendChild(document.createElement('div'));
    dialog.setAttribute('role', 'dialog');
    backOnline();
    expect(reload).not.toHaveBeenCalled();
    dialog.remove();
  });

  it('navigator sans onLine (serveur Node) : traite comme en ligne', () => {
    onLine(undefined as unknown as boolean);
    show();
    expect(screen.getByText(onlineTitle)).toBeInTheDocument();
    expect(capture).toHaveBeenCalledTimes(1);
  });
});
