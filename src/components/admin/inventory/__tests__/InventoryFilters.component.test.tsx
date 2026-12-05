// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import InventoryFilters from '../InventoryFilters';
import type { StockLevel } from '@/lib/inventory/stock-level';

function setup(levels: StockLevel[], setLevels = vi.fn()) {
  render(
    <NextIntlClientProvider locale="fr-FR" messages={messages}>
      <InventoryFilters
        levels={levels}
        setLevels={setLevels}
        lowCount={3}
        outCount={2}
        okCount={7}
      />
    </NextIntlClientProvider>,
  );
  return setLevels;
}

describe('InventoryFilters - puces de niveau de stock combinables', () => {
  afterEach(cleanup);

  it('affiche le compteur exact de chaque puce', () => {
    setup([]);
    expect(screen.getByRole('button', { name: /Rupture\s*2/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Stock bas\s*3/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Stock OK\s*7/ })).toBeInTheDocument();
  });

  it('choisit un niveau au clic', () => {
    const set = setup([]);
    fireEvent.click(screen.getByRole('button', { name: /Rupture/ }));
    expect(set).toHaveBeenCalledWith(['out']);
  });

  it('combinaison: Rupture + Stock bas se cumulent', () => {
    const set = setup(['out']);
    fireEvent.click(screen.getByRole('button', { name: /Stock bas/ }));
    expect(set).toHaveBeenCalledWith(['out', 'low']);
  });

  it('temoin: recliquer la puce active la retire, sans valeur vide ni doublon', () => {
    const set = setup(['out', 'low']);
    fireEvent.click(screen.getByRole('button', { name: /Stock bas/ }));
    expect(set).toHaveBeenCalledWith(['out']);
  });

  it('le bouton Effacer n apparait que lorsqu un niveau est actif et vide la selection', () => {
    const none = setup([]);
    expect(screen.queryByRole('button', { name: /Effacer/ })).not.toBeInTheDocument();
    expect(none).not.toHaveBeenCalled();
    cleanup();
    const set = setup(['low']);
    fireEvent.click(screen.getByRole('button', { name: /Effacer/ }));
    expect(set).toHaveBeenCalledWith([]);
  });
});
