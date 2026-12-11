// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';

// Les cles sont rendues telles quelles : on verifie le cablage, pas la traduction.
vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string) => key,
}));

import Footer from '../Footer';

describe('Footer : acces au formulaire de la beta', () => {
  it('a un lien Donner mon avis (beta) vers /beta/retours, a cote du support', async () => {
    render(await Footer());
    expect(screen.getByText('columns.company.links.betaFeedback').closest('a')).toHaveAttribute(
      'href',
      '/beta/retours',
    );
    // Temoin : le lien voisin existe toujours, la colonne n'a pas ete remplacee.
    expect(screen.getByText('columns.company.links.support').closest('a')).toHaveAttribute(
      'href',
      '/support',
    );
  });
});
