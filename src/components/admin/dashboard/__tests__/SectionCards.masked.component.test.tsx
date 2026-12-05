// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));

import { SectionCards, type SectionCardData } from '../SectionCards';

const base: SectionCardData = {
  desc: 'Chiffre du jour',
  value: '1000',
  deltaText: '+12%',
  up: true,
  line1: 'Pas encore de tendance',
  line2: 'Description',
};

describe('SectionCards: valeur masquee', () => {
  it('masquee: ni tendance ni badge, la description reste', () => {
    render(<SectionCards cards={[{ ...base, value: '***', masked: true }]} />);
    expect(screen.queryByText('Pas encore de tendance')).not.toBeInTheDocument();
    expect(screen.queryByText('+12%')).not.toBeInTheDocument();
    expect(screen.getByText('Description')).toBeVisible();
  });

  it('visible (temoin): la tendance est affichee', () => {
    render(<SectionCards cards={[base]} />);
    expect(screen.getByText('Pas encore de tendance')).toBeInTheDocument();
    expect(screen.getByText('+12%')).toBeInTheDocument();
  });
});
