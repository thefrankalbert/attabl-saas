// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import TeamStarterCard from '../TeamStarterCard';
import type { StaffPoste } from '@/types/permission.types';

afterEach(cleanup);

function setup(solo: boolean, postes: StaffPoste[]) {
  const onInvite = vi.fn();
  render(
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      <TeamStarterCard solo={solo} postes={postes} onInvite={onInvite} />
    </NextIntlClientProvider>,
  );
  return onInvite;
}

describe('TeamStarterCard (lot 4 B)', () => {
  it('equipe type : un bouton par poste, le clic sur Cuisinier invite en cuisinier', () => {
    const onInvite = setup(false, ['waiter', 'cook']);
    expect(screen.getByText('Votre équipe type')).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: /au poste Serveur/ }));
    expect(onInvite).toHaveBeenLastCalledWith('waiter');
    fireEvent.click(screen.getByRole('button', { name: /au poste Cuisinier/ }));
    expect(onInvite).toHaveBeenLastCalledWith('cook');
  });

  it('le texte nomme les postes proposes', () => {
    setup(false, ['waiter', 'cook']);
    expect(screen.getByText(/Pour un établissement comme le vôtre : .+, .+\./)).toBeInTheDocument();
  });

  it('temoin negatif : solo affiche "Vous gerez seul" et aucun bouton', () => {
    setup(true, []);
    expect(screen.getByText('Vous gérez seul')).toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByText('Votre équipe type')).not.toBeInTheDocument();
  });
});
