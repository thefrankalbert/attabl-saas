// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import PostesPicker from '../PostesPicker';
import { STAFF_POSTES, type StaffPoste } from '@/types/permission.types';

afterEach(cleanup);

function setup(props: { suggested?: StaffPoste[]; grantable?: readonly StaffPoste[] }) {
  return render(
    <NextIntlClientProvider locale="fr-FR" messages={fr}>
      <p id="lbl">Postes</p>
      <PostesPicker
        idPrefix="t"
        labelledBy="lbl"
        value={[]}
        onChange={() => undefined}
        grantable={props.grantable ?? STAFF_POSTES}
        suggested={props.suggested}
      />
    </NextIntlClientProvider>,
  );
}

const ids = (root: HTMLElement) =>
  Array.from(root.querySelectorAll('button[role="checkbox"]')).map((n) => n.id);

describe('PostesPicker : postes de depart (lot 4 B)', () => {
  it('avec suggested : "Pour votre etablissement" = Serveur puis Cuisinier, "Autres postes" = le reste en ordre canonique', () => {
    setup({ suggested: ['waiter', 'cook'] });
    const first = screen.getByRole('group', { name: 'Pour votre établissement' });
    const other = screen.getByRole('group', { name: 'Autres postes' });
    expect(ids(first)).toEqual(['t-waiter', 't-cook']);
    expect(ids(other)).toEqual(
      STAFF_POSTES.filter((p) => p !== 'waiter' && p !== 'cook').map((p) => `t-${p}`),
    );
  });

  it('temoin negatif : sans suggested, un seul groupe, memes id, ordre canonique', () => {
    setup({});
    expect(screen.queryByText('Pour votre établissement')).not.toBeInTheDocument();
    expect(screen.queryByText('Autres postes')).not.toBeInTheDocument();
    const group = screen.getByRole('group', { name: 'Postes' });
    expect(ids(group)).toEqual(STAFF_POSTES.map((p) => `t-${p}`));
  });

  it('un poste suggere mais non donnable n est dans aucun des deux groupes', () => {
    setup({ suggested: ['waiter', 'cook'], grantable: STAFF_POSTES.filter((p) => p !== 'cook') });
    expect(document.getElementById('t-cook')).toBeNull();
    expect(document.getElementById('t-waiter')).not.toBeNull();
  });

  it('sans autre poste, le titre "Autres postes" n est pas rendu', () => {
    setup({ suggested: ['waiter'], grantable: ['waiter'] });
    expect(screen.queryByText('Autres postes')).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('group', { name: 'Postes' })).getAllByRole('checkbox'),
    ).toHaveLength(1);
  });
});
