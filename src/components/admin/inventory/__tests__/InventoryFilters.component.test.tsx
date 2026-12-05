// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import InventoryFilters from '../InventoryFilters';

function setup(filterStatus: 'all' | 'low' | 'out' | 'ok', setFilterStatus = vi.fn()) {
  render(
    <NextIntlClientProvider locale="fr-FR" messages={messages}>
      <InventoryFilters
        filterStatus={filterStatus}
        setFilterStatus={setFilterStatus}
        lowCount={3}
        outCount={2}
        okCount={7}
        totalCount={12}
      />
    </NextIntlClientProvider>,
  );
  return setFilterStatus;
}

describe('InventoryFilters - puces de niveau de stock', () => {
  afterEach(cleanup);

  it('affiche le compteur exact de chaque puce', () => {
    setup('all');
    expect(screen.getByRole('radio', { name: /Tout\s*12/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Rupture\s*2/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Stock bas\s*3/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Stock OK\s*7/ })).toBeInTheDocument();
  });

  it('choisit un niveau au clic', () => {
    const set = setup('all');
    fireEvent.click(screen.getByRole('radio', { name: /Rupture/ }));
    expect(set).toHaveBeenCalledWith('out');
  });

  it('temoin: recliquer la puce active revient a "Tous", jamais a une valeur vide', () => {
    const set = setup('low');
    fireEvent.click(screen.getByRole('radio', { name: /Stock bas/ }));
    expect(set).toHaveBeenCalledWith('all');
    expect(set).not.toHaveBeenCalledWith('');
  });
});
