// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { PromoSection } from '../PromoSection';

// Same stub as the beta form tests: framer-motion animations canceled at
// teardown in happy-dom raise unhandled AbortErrors.
vi.mock('framer-motion', () => {
  const strip = ({ children, ...rest }: Record<string, unknown>) => {
    const dom: Record<string, unknown> = {};
    for (const k of ['className', 'id', 'role']) if (k in rest) dom[k] = rest[k];
    return React.createElement('div', dom, children as React.ReactNode);
  };
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    motion: new Proxy({}, { get: () => strip }),
  };
});

const base = {
  appliedCoupon: { code: 'PROMO', discountAmount: 1000 },
  promoOpen: false,
  setPromoOpen: vi.fn(),
  promoInput: '',
  setPromoInput: vi.fn(),
  promoError: null,
  setPromoError: vi.fn(),
  promoApplying: false,
  promoJustApplied: false,
  onApply: vi.fn(),
  onRemove: vi.fn(),
  currencyCode: 'XOF' as const,
  formatDisplayPrice: (amount: number) => `${amount} F`,
  labels: {
    promoCode: 'Code promo',
    promoCodePlaceholder: 'Code',
    apply: 'Appliquer',
    promoApplied: 'Applique',
    ariaRemovePromo: 'Retirer',
    close: 'Fermer',
    promoPending: 'Remise en cours de verification',
  },
};

// M-2 (contre-revue de #667): le badge ne montre jamais la remise d'un ancien
// panier, seulement celle que le serveur a confirmee pour le panier actuel.
describe('PromoSection, remise confirmee', () => {
  it('panier change, pas encore confirme: pas de montant, une mention d attente', () => {
    render(<PromoSection {...base} confirmedDiscount={{ amount: 0, pending: true }} />);
    expect(screen.getByText('Remise en cours de verification')).toBeInTheDocument();
    expect(screen.queryByText('-1000 F')).not.toBeInTheDocument();
  });

  it('confirme: le montant confirme, pas celui de l ancien panier', () => {
    render(<PromoSection {...base} confirmedDiscount={{ amount: 3000, pending: false }} />);
    expect(screen.getByText('-3000 F')).toBeInTheDocument();
    expect(screen.queryByText('-1000 F')).not.toBeInTheDocument();
  });
});
