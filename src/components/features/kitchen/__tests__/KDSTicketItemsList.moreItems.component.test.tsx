// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import KDSTicketItemsList from '../KDSTicketItemsList';
import type { KitchenOrderItem } from '@/types/admin.types';

const tSpy = vi.fn((key: string, values?: Record<string, unknown>) =>
  values ? `${key}:${JSON.stringify(values)}` : key,
);

vi.mock('next-intl', () => ({
  useLocale: () => 'fr-FR',
  useTranslations: () => tSpy,
}));

function makeItems(n: number): KitchenOrderItem[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `i-${i}`,
    name: `Article ${i}`,
    quantity: 1,
    price: 1000,
    item_status: 'pending',
  })) as unknown as KitchenOrderItem[];
}

describe('KDSTicketItemsList moreItems', () => {
  it('passe le nombre d articles masques au pluriel ICU', () => {
    render(
      <KDSTicketItemsList
        orderId="o-1"
        items={makeItems(6)}
        expanded={false}
        setExpanded={vi.fn()}
        hasCourses={false}
        isMock={false}
      />,
    );
    expect(screen.getByText('moreItems:{"count":2}')).toBeInTheDocument();
  });
});
