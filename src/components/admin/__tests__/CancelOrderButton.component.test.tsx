// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import type { Order } from '@/types/admin.types';

// Troisieme contre-audit du lot A: une commande ancienne (d'ardoise, remboursee)
// doit pouvoir etre annulee depuis sa fiche, avec l'action serveur existante.

const { mockUpdateStatus, mockToast } = vi.hoisted(() => ({
  mockUpdateStatus: vi.fn(),
  mockToast: vi.fn(),
}));
vi.mock('@/app/actions/orders', () => ({ actionUpdateOrderStatus: mockUpdateStatus }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }));

// Lot 3 : le bouton lit les droits du membre. `levels` est modifiable par test.
const { perms, mockAskOverride } = vi.hoisted(() => ({
  perms: {
    levels: {} as Record<string, 'full' | 'limited' | null>,
  },
  mockAskOverride: vi.fn(),
}));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    levels: perms.levels,
    can: (req: unknown) =>
      Array.isArray(req)
        ? req.every((c: string) => perms.levels[c] === 'full')
        : typeof req === 'string'
          ? perms.levels[req] === 'full'
          : false,
  }),
}));
vi.mock('@/components/admin/useManagerOverride', () => ({
  useManagerOverride: () => ({ askOverride: mockAskOverride, overrideDialog: null }),
}));

const MANAGER = {
  'orders.pay': 'full',
  'orders.refund': 'full',
  'orders.cancel': 'full',
  'orders.discount': 'full',
} as const;
const CASHIER = {
  'orders.pay': 'full',
  'orders.refund': 'limited',
  'orders.cancel': 'limited',
  'orders.discount': 'limited',
} as const;

import { CancelOrderButton } from '../order-details/CancelOrderButton';

type Overrides = Partial<Pick<Order, 'status' | 'payment_status'>>;

function renderButton(
  overrides: Overrides,
  levels: Record<string, 'full' | 'limited' | null> = { ...MANAGER },
  onCancelled = vi.fn(),
) {
  perms.levels = levels;
  const order = {
    id: 'o1',
    tenant_id: 't1',
    status: 'delivered',
    payment_status: 'refunded',
    ...overrides,
  } as unknown as Order;
  render(
    <NextIntlClientProvider locale="fr-FR" messages={messages}>
      <CancelOrderButton order={order} onCancelled={onCancelled} />
    </NextIntlClientProvider>,
  );
  return onCancelled;
}

const cancelButton = () => screen.queryByRole('button', { name: 'Annuler la commande' });

describe('CancelOrderButton', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it.each(['refunded', 'partial', 'pending'] as const)(
    'visible (gerant) pour une commande servie au statut de paiement %s',
    (payment_status) => {
      renderButton({ payment_status });
      expect(cancelButton()).toBeInTheDocument();
    },
  );

  it('visible pour un statut de paiement NULL (vaut pending)', () => {
    renderButton({ payment_status: null as unknown as Order['payment_status'] });
    expect(cancelButton()).toBeInTheDocument();
  });

  // Temoins: la ou cancelOrder refuse, ou sans le droit de l'action, rien.
  it('absent pour une commande payee', () => {
    renderButton({ payment_status: 'paid' });
    expect(cancelButton()).toBeNull();
  });

  it('absent pour une commande deja annulee', () => {
    renderButton({ status: 'cancelled' });
    expect(cancelButton()).toBeNull();
  });

  it('absent sans le droit Annuler (chef)', () => {
    renderButton({}, { 'orders.cancel': null });
    expect(cancelButton()).toBeNull();
  });

  // Quatrieme contre-audit, puis lot 3 : la base refuse au caissier une
  // commande remboursee ou offerte (autorite argent) et un acompte (Rembourser).
  it.each(['refunded', 'comp', 'partial'] as const)(
    'caissier (sans autorite sur l argent) + %s: absent',
    (payment_status) => {
      renderButton({ payment_status }, { ...CASHIER });
      expect(cancelButton()).toBeNull();
    },
  );

  it('caissier + commande impayee: le bouton reste (avec le code)', () => {
    renderButton({ payment_status: 'pending' }, { ...CASHIER });
    expect(cancelButton()).toBeInTheDocument();
  });

  it.each(['refunded', 'comp', 'partial'] as const)(
    'gerant (autorite sur l argent) + %s: present',
    (payment_status) => {
      renderButton({ payment_status });
      expect(cancelButton()).toBeInTheDocument();
    },
  );

  it('caissier : le code du responsable est demande, puis l autorisation va a l action', async () => {
    mockAskOverride.mockResolvedValue('aut-1');
    mockUpdateStatus.mockResolvedValue({ success: true });
    const onCancelled = renderButton({ payment_status: 'pending' }, { ...CASHIER });
    fireEvent.click(cancelButton() as HTMLElement);
    const confirm = await screen.findByRole('alertdialog');
    fireEvent.click(
      Array.from(confirm.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Annuler la commande',
      ) as HTMLElement,
    );
    await waitFor(() =>
      expect(mockAskOverride).toHaveBeenCalledWith({ act: 'cancel', orderId: 'o1' }),
    );
    await waitFor(() =>
      expect(mockUpdateStatus).toHaveBeenCalledWith('t1', 'o1', 'cancelled', 'aut-1'),
    );
    await waitFor(() => expect(onCancelled).toHaveBeenCalled());
  });

  it('caissier qui renonce au code : rien n est envoye', async () => {
    mockAskOverride.mockResolvedValue(null);
    renderButton({ payment_status: 'pending' }, { ...CASHIER });
    fireEvent.click(cancelButton() as HTMLElement);
    const confirm = await screen.findByRole('alertdialog');
    fireEvent.click(
      Array.from(confirm.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Annuler la commande',
      ) as HTMLElement,
    );
    await waitFor(() => expect(mockAskOverride).toHaveBeenCalled());
    expect(mockUpdateStatus).not.toHaveBeenCalled();
  });

  it('demande confirmation, puis appelle l action existante et rafraichit', async () => {
    mockUpdateStatus.mockResolvedValue({ success: true });
    const onCancelled = renderButton({});
    fireEvent.click(cancelButton() as HTMLElement);
    // Rien n'est envoye avant la confirmation.
    expect(mockUpdateStatus).not.toHaveBeenCalled();
    const confirm = await screen.findByRole('alertdialog');
    fireEvent.click(
      Array.from(confirm.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Annuler la commande',
      ) as HTMLElement,
    );
    await waitFor(() =>
      expect(mockUpdateStatus).toHaveBeenCalledWith('t1', 'o1', 'cancelled', undefined),
    );
    await waitFor(() => expect(onCancelled).toHaveBeenCalled());
    expect(mockToast).toHaveBeenCalledWith({ title: 'Commande annulée' });
  });

  it('erreur du serveur: message affiche, pas de rafraichissement', async () => {
    mockUpdateStatus.mockResolvedValue({ error: 'Votre role ne permet pas' });
    const onCancelled = renderButton({});
    fireEvent.click(cancelButton() as HTMLElement);
    const confirm = await screen.findByRole('alertdialog');
    fireEvent.click(
      Array.from(confirm.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Annuler la commande',
      ) as HTMLElement,
    );
    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith({
        title: 'Annulation impossible',
        description: 'Votre role ne permet pas',
        variant: 'destructive',
      }),
    );
    expect(onCancelled).not.toHaveBeenCalled();
  });

  // Verification visuelle du lot A (D4): a la fermeture de la boite, le focus
  // revient au bouton qui l'a ouverte, pas a BODY.
  it.each(['Garder la commande', 'Echap'])(
    'apres %s, le bouton reprend le focus',
    async (geste) => {
      renderButton({});
      const button = cancelButton() as HTMLElement;
      button.focus();
      fireEvent.click(button);
      const dialog = await screen.findByRole('alertdialog');
      if (geste === 'Echap') {
        fireEvent.keyDown(dialog, { key: 'Escape' });
      } else {
        fireEvent.click(screen.getByRole('button', { name: 'Garder la commande' }));
      }
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(cancelButton()));
      expect(mockUpdateStatus).not.toHaveBeenCalled();
    },
  );
});
