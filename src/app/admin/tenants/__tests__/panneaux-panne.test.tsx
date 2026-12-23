// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup } from '@testing-library/react';

// Pendant une panne, "non charge" ne doit pas se lire comme "rien": ni "Tout
// roule, aucune alerte", ni "Aucune commande encore", ni "Pas assez de donnees".

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k, useLocale: () => 'fr-FR' }));

import { AlertsPanel } from '@/components/admin/tenants/v2/AlertsPanel';
import { FluxList } from '@/components/admin/tenants/v2/FluxList';
import { ChartPanelMinimal } from '@/components/admin/tenants/v2/ChartPanelMinimal';

afterEach(cleanup);

function panneaux(unavailable: boolean) {
  return (
    <>
      <AlertsPanel alerts={[]} onOpenDashboard={vi.fn()} unavailable={unavailable} />
      <FluxList orders={[]} unavailable={unavailable} />
      <ChartPanelMinimal
        data={[]}
        mode="revenue"
        period="day"
        onModeChange={vi.fn()}
        onPeriodChange={vi.fn()}
        currencyLabel="FCFA"
        unavailable={unavailable}
      />
    </>
  );
}

describe('panneaux pendant une panne', () => {
  const RIEN = ['alerts.empty', 'empty', 'chart.notEnoughData'];

  it('n affirme pas qu il n y a rien', () => {
    render(panneaux(true));
    for (const texte of RIEN) expect(screen.queryByText(texte)).toBeNull();
    expect(screen.getAllByText('-')).toHaveLength(3);
  });

  it('temoin: sans panne, les trois etats vides s affichent', () => {
    render(panneaux(false));
    for (const texte of RIEN) expect(screen.getByText(texte)).toBeInTheDocument();
  });
});
