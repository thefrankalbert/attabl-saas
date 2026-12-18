// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import type { StaffPoste } from '@/types/permission.types';
import { FirstStepsChecklist, type FirstStepsState } from '../FirstStepsChecklist';

function wrap(state: FirstStepsState, teamPostes?: StaffPoste[]) {
  return render(
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      <FirstStepsChecklist state={state} adminBase="/sites/demo/admin" teamPostes={teamPostes} />
    </NextIntlClientProvider>,
  );
}

describe('FirstStepsChecklist', () => {
  it('coche d apres les donnees: seule la vente reste a faire', () => {
    wrap({ qr: true, team: true, sale: false });
    expect(screen.getAllByText('Fait')).toHaveLength(2);
    expect(screen.getAllByText('À faire')).toHaveLength(1);
  });

  it('progression en pourcentage: "2 sur 3 (67 %)" et barre a 67', () => {
    wrap({ qr: true, team: true, sale: false });
    expect(screen.getByText(/2 sur 3 \(67\s%\)/)).toBeInTheDocument();
    const bar = screen.getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '67');
    expect(bar).toHaveAccessibleName('2 étapes faites sur 3');
  });

  it('progression: au singulier a une etape faite (accord)', () => {
    wrap({ qr: true, team: false, sale: false });
    expect(screen.getByRole('progressbar')).toHaveAccessibleName('1 étape faite sur 3');
    expect(screen.getByText(/1 sur 3 \(33\s%\)/)).toBeInTheDocument();
  });

  it('chaque geste mene a son ecran, et l aide ouvre WhatsApp', () => {
    wrap({ qr: false, team: false, sale: false });
    expect(screen.getByRole('link', { name: /Imprimer vos QR codes/ })).toHaveAttribute(
      'href',
      '/sites/demo/admin/qr-codes',
    );
    expect(screen.getByRole('link', { name: /Ajouter votre équipe/ })).toHaveAttribute(
      'href',
      '/sites/demo/admin/users',
    );
    expect(screen.getByRole('link', { name: /première vente test/ })).toHaveAttribute(
      'href',
      '/sites/demo/admin/pos',
    );
    expect(screen.getByRole('link', { name: /WhatsApp/ })).toHaveAttribute(
      'href',
      expect.stringContaining('wa.me/22665565411'),
    );
  });

  it('temoin negatif: les trois gestes faits, le bloc disparait', () => {
    const { container } = wrap({ qr: true, team: true, sale: true });
    expect(container).toBeEmptyDOMElement();
  });

  it('etape non montree (null): ni lien ni compte, et le bloc disparait quand le reste est fait', () => {
    const { container } = wrap({ qr: false, team: null, sale: null });
    expect(screen.queryByRole('link', { name: /Ajouter votre équipe/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /première vente test/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Imprimer vos QR codes/ })).toBeInTheDocument();
    expect(container).not.toBeEmptyDOMElement();
  });

  it('temoin: seules les etapes montrees comptent pour faire disparaitre le bloc', () => {
    const { container } = wrap({ qr: true, team: null, sale: null });
    expect(container).toBeEmptyDOMElement();
  });
});

describe('FirstStepsChecklist : aide de l etape equipe (lot 4 B)', () => {
  it('avec des postes de depart : l aide les nomme', () => {
    wrap({ qr: true, team: false, sale: true }, ['waiter', 'cook']);
    expect(screen.getByText(/^Pour vous : .+, .+\.$/)).toBeInTheDocument();
    expect(screen.queryByText(/chacun son accès/)).toBeNull();
  });

  it('temoin negatif : sans postes, l aide d avant', () => {
    wrap({ qr: true, team: false, sale: true });
    expect(screen.getByText(/chacun son accès/)).toBeInTheDocument();
    expect(screen.queryByText(/Pour vous :/)).toBeNull();
  });

  it('temoin negatif : liste vide, l aide d avant', () => {
    wrap({ qr: true, team: false, sale: true }, []);
    expect(screen.getByText(/chacun son accès/)).toBeInTheDocument();
  });

  it('team null (gere seul) : etape absente, meme avec des postes', () => {
    wrap({ qr: false, team: null, sale: true }, ['waiter']);
    expect(screen.queryByRole('link', { name: /Ajouter votre équipe/ })).toBeNull();
  });
});
