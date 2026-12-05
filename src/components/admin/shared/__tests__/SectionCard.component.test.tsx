// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { Settings01Icon } from '@hugeicons/core-free-icons';
import { SectionCard } from '../SectionCard';

describe('SectionCard: niveau de titre', () => {
  it('avec headingLevel, le titre est un vrai titre de ce niveau', () => {
    render(
      <SectionCard icon={Settings01Icon} title="Securite" headingLevel="h2">
        contenu
      </SectionCard>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Securite' })).toBeInTheDocument();
  });

  it('temoin: sans headingLevel, rien ne change (aucun titre ajoute)', () => {
    render(
      <SectionCard icon={Settings01Icon} title="Securite">
        contenu
      </SectionCard>,
    );
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.getByText('Securite')).toBeInTheDocument();
  });
});
