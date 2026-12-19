// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import type { StockMovement } from '@/types/inventory.types';
import StockHistoryMobileCard from '../StockHistoryMobileCard';

vi.mock('next-intl', () => ({ useLocale: () => 'fr-FR', useTranslations: () => (k: string) => k }));

describe('StockHistoryMobileCard', () => {
  it('quantite avec la virgule francaise', () => {
    const movement = { quantity: -0.02, movement_type: 'order_destock' } as StockMovement;
    render(<StockHistoryMobileCard movement={movement} formatDate={() => ''} />);
    expect(screen.getByText('-0,02')).toBeInTheDocument();
  });
});
