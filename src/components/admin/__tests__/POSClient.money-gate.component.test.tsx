// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { getEffectiveLevels } from '@/lib/permissions';
import type { Poste } from '@/types/permission.types';
import { PaymentMethodsProvider } from '@/contexts/PaymentMethodsContext';
import POSClient from '../POSClient';

// Decision du proprietaire (2026-11-09): le serveur prend les commandes a la
// caisse sans toucher a l'argent. POSClient decide ce que le panier montre:
// sans `orders.pay`, ni "Valider le paiement" ni coupon (une remise).

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ back: vi.fn(), push: vi.fn() }),
  useParams: () => ({ site: 'demo' }),
}));
vi.mock('@/hooks/useSegmentTerms', () => ({
  useSegmentTerms: () => new Proxy({}, { get: (_t, k) => String(k) }),
}));
vi.mock('@/hooks/useDevice', () => ({ useDevice: () => ({ isMobile: false }) }));
vi.mock('@/hooks/useContextualShortcuts', () => ({ useContextualShortcuts: () => {} }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));
vi.mock('@/services/order.service', () => ({ createOrderService: vi.fn() }));
vi.mock('@/hooks/usePosUnpaidOrders', () => ({
  usePosUnpaidOrders: () => ({ unpaidOrders: [], loading: false, refresh: vi.fn() }),
}));
vi.mock('@/hooks/usePOSData', () => ({
  usePOSData: () => ({
    loading: false,
    cart: [],
    menuItems: [],
    addToCart: vi.fn(),
    allTables: [],
    occupiedTableNumbers: new Set<string>(),
    enableCoupons: true,
  }),
}));
vi.mock('@/components/admin/useManagerOverride', () => ({
  useManagerOverride: () => ({ askOverride: vi.fn(), overrideDialog: null }),
}));
vi.mock('../RoleGuard', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/features/pos/POSProductBrowser', () => ({ default: () => null }));
vi.mock('@/components/features/pos/POSUnpaidPanel', () => ({ default: () => null }));
vi.mock('@/components/admin/PaymentModal', () => ({ default: () => null }));
vi.mock('@/components/admin/service/ReassignTableDialog', () => ({
  ReassignTableDialog: () => null,
}));
vi.mock('@/components/features/pos/POSCart', () => ({
  default: (props: { enableCoupons: boolean; onCheckout?: () => void }) => (
    <div
      data-testid="cart"
      data-coupons={String(props.enableCoupons)}
      data-checkout={String(Boolean(props.onCheckout))}
    />
  ),
}));

function renderAs(poste: Poste, methods: readonly string[] | null = null) {
  render(
    <PermissionsProvider postes={[poste]} levels={getEffectiveLevels({ postes: [poste] })}>
      <PaymentMethodsProvider methods={methods}>
        <POSClient tenantId="t1" />
      </PaymentMethodsProvider>
    </PermissionsProvider>,
  );
  return screen.getByTestId('cart');
}

// Lot 3 (F.4, F.5) : le serveur encaisse le mobile money declare seulement ;
// un coupon (une remise) lui demande le code d'un responsable, en ligne.
describe('Caisse: encaisser selon le niveau, coupon selon Remise', () => {
  it('le serveur, restaurant sans mobile money : pas d encaissement', () => {
    const cart = renderAs('waiter', ['cash', 'card']);
    expect(cart).toHaveAttribute('data-checkout', 'false');
  });

  it('le serveur, mobile money active : encaissement et coupon (avec le code)', () => {
    const cart = renderAs('waiter', ['cash', 'wave']);
    expect(cart).toHaveAttribute('data-checkout', 'true');
    expect(cart).toHaveAttribute('data-coupons', 'true');
  });

  it('le chef ne voit ni encaissement ni coupon', () => {
    const cart = renderAs('chef');
    expect(cart).toHaveAttribute('data-checkout', 'false');
    expect(cart).toHaveAttribute('data-coupons', 'false');
  });

  it('le caissier voit encaissement et coupon', () => {
    const cart = renderAs('cashier');
    expect(cart).toHaveAttribute('data-checkout', 'true');
    expect(cart).toHaveAttribute('data-coupons', 'true');
  });
});
