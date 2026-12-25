// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { TenantProvider } from '@/contexts/TenantContext';
import { TerminalOrderCard } from '../TerminalOrderCard';
import type { OrderRecord } from '../types';

vi.mock('next-intl', () => ({
  useTimeZone: () => 'Africa/Abidjan',
  useTranslations: () => (key: string) => key,
  useLocale: () => 'fr-FR',
}));
vi.mock('@/contexts/CurrencyContext', () => ({
  useDisplayCurrency: () => ({ formatDisplayPrice: (n: number) => `${n} FCFA` }),
}));

const commande = (over: Partial<OrderRecord>): OrderRecord => ({
  id: 'o1',
  order_number: 'CMD-1',
  status: 'delivered',
  total: 0,
  tip_amount: 0,
  amountsHidden: false,
  table_number: '4',
  items: [],
  created_at: '2026-11-01T12:00:00Z',
  service_type: 'dine_in',
  ...over,
});

function rendre(order: OrderRecord) {
  return render(
    <TenantProvider slug="resto" tenantId="t1" tenant={null} orderingPaused>
      <TerminalOrderCard order={order} tenantSlug="resto" currency="XOF" onReorder={vi.fn()} />
    </TenantProvider>,
  );
}

describe('TerminalOrderCard, montants masques', () => {
  it('amountsHidden: aucun prix, aucun "0"', () => {
    const { container } = rendre(commande({ amountsHidden: true }));

    expect(screen.getByText('CMD-1')).toBeInTheDocument();
    expect(container.textContent).not.toContain('FCFA');
    expect(container.textContent).not.toMatch(/\b0\b/);
  });

  it('amountsHidden: false (temoin) affiche le total avec le pourboire', () => {
    rendre(commande({ total: 3000, tip_amount: 200 }));

    expect(screen.getByText('3200 FCFA')).toBeInTheDocument();
  });
});
