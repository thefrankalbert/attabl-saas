// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import { ProductRankingTable } from '../ProductRankingTable';
import { TopProductsCard } from '../TopProductsCard';
import { ReportsSummaryHeader } from '../ReportsSummaryHeader';
import type { TopItem } from '../reports.types';

vi.mock('@/components/admin/AdminPageHeader', () => ({ default: () => null }));

// Lot 2, decision 6 : sans `reports.money`, la base ne rend aucun montant
// (`revenue` null). Aucun ecran ne doit le transformer en "0 FCFA".

const fmt = (v: number) => `${v} FCFA`;
const wrap = (ui: React.ReactElement) => (
  <NextIntlClientProvider locale="fr-FR" messages={messages}>
    {ui}
  </NextIntlClientProvider>
);

const MENU_ONLY: TopItem[] = [
  { id: 'a', name: 'Poulet braise', quantity: 12, revenue: null },
  { id: 'b', name: 'Jus de bissap', quantity: 7, revenue: null },
];
const WITH_MONEY: TopItem[] = [
  { id: 'a', name: 'Poulet braise', quantity: 12, revenue: 60000 },
  { id: 'b', name: 'Jus de bissap', quantity: 7, revenue: 7000 },
];

describe('ProductRankingTable', () => {
  afterEach(cleanup);

  it('revenus nuls : les quantites sont la, aucune colonne de montant, jamais de 0', () => {
    render(wrap(<ProductRankingTable topItems={MENU_ONLY} fmt={fmt} />));
    expect(screen.getByText('Poulet braise')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: "Chiffre d'affaires" })).toBeNull();
    expect(screen.queryByText(/FCFA/)).toBeNull();
    expect(screen.queryByText('0')).toBeNull();
    expect(screen.getAllByRole('columnheader')).toHaveLength(3);
  });

  it('temoin, avec montants : la colonne et les montants s affichent', () => {
    render(wrap(<ProductRankingTable topItems={WITH_MONEY} fmt={fmt} />));
    expect(screen.getByRole('columnheader', { name: "Chiffre d'affaires" })).toBeInTheDocument();
    expect(screen.getByText('60000 FCFA')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader')).toHaveLength(4);
  });
});

describe('TopProductsCard', () => {
  afterEach(cleanup);

  it('revenus nuls : pas de montant a droite des plats', () => {
    render(wrap(<TopProductsCard topItems={MENU_ONLY} fmt={fmt} />));
    expect(screen.getByText('Poulet braise')).toBeInTheDocument();
    expect(screen.queryByText(/FCFA/)).toBeNull();
  });

  it('temoin, avec montants : le montant de chaque plat s affiche', () => {
    render(wrap(<TopProductsCard topItems={WITH_MONEY} fmt={fmt} />));
    expect(screen.getByText('60000 FCFA')).toBeInTheDocument();
    expect(screen.getByText('7000 FCFA')).toBeInTheDocument();
  });
});

describe('ReportsSummaryHeader - withMoney', () => {
  afterEach(cleanup);

  const props = {
    fmt,
    period: 'today' as const,
    setPeriod: () => {},
    summary: { revenue: 5500, orders: 3, avgBasket: 1833, tips: 800 },
    revenueTrend: 0,
    ordersTrend: 0,
    basketTrend: 0,
    exporting: false,
    exportingCsv: false,
    onExportCSV: () => {},
    onExportPDF: () => {},
  };

  it('withMoney faux : aucune tuile de chiffre, aucun montant', () => {
    const { container } = render(wrap(<ReportsSummaryHeader {...props} withMoney={false} />));
    expect(screen.queryByText("Chiffre d'affaires")).toBeNull();
    expect(screen.queryByText('Ticket moyen')).toBeNull();
    expect(screen.queryByText(/FCFA/)).toBeNull();
    expect(container.querySelector('[data-testid="report-kpis"]')).toBeNull();
  });

  it('temoin, withMoney par defaut : les trois tuiles sont la', () => {
    const { container } = render(wrap(<ReportsSummaryHeader {...props} />));
    const grid = container.querySelector('[data-testid="report-kpis"]') as HTMLElement;
    expect(grid).not.toBeNull();
    expect(within(grid).getByText("Chiffre d'affaires")).toBeInTheDocument();
    expect(within(grid).getByText('Ticket moyen')).toBeInTheDocument();
    expect(within(grid).getByText('5500 FCFA')).toBeInTheDocument();
  });
});
