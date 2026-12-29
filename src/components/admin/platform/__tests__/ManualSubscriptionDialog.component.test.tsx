// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import {
  ManualSubscriptionDialog,
  type ManualSubscriptionTarget,
} from '../ManualSubscriptionDialog';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/app/actions/mobile-money-admin', () => ({
  actionGetManualSubscriptionState: vi.fn(async () => ({ error: 'hors sujet' })),
  actionManualActivateSubscription: vi.fn(),
}));

afterEach(cleanup);

// Radix Select a besoin de ces API que happy-dom ne fournit pas.
Object.assign(Element.prototype, {
  hasPointerCapture: () => false,
  setPointerCapture: () => undefined,
  releasePointerCapture: () => undefined,
  scrollIntoView: () => undefined,
});

async function payerPar(moyen: string) {
  await userEvent.click(screen.getByRole('combobox', { name: 'Moyen de paiement' }));
  await userEvent.click(await screen.findByRole('option', { name: moyen }));
}

const TARGET = { id: '11111111-1111-4111-8111-111111111111', name: 'Resto', currency: 'XOF' };
const reverifiable = <T,>(fn: () => Promise<T>) => fn();
const vue = (target: ManualSubscriptionTarget | null) => (
  <NextIntlClientProvider locale="fr-FR" timeZone="UTC" messages={messages}>
    <ManualSubscriptionDialog target={target} onClose={() => {}} reverifiable={reverifiable} />
  </NextIntlClientProvider>
);
const champ = () => screen.getByLabelText<HTMLInputElement>('Référence du reçu');

describe('ManualSubscriptionDialog: numero de recu propose', () => {
  it('reste le meme tant que la fenetre est ouverte, change a la suivante', async () => {
    const { rerender } = render(vue(TARGET));
    const premier = champ().value;
    expect(premier).toMatch(/^ATTABL-\d{8}-[A-HJ-NP-Z2-9]{6}$/);

    rerender(vue(TARGET));
    await screen.findByText('hors sujet');
    expect(champ().value).toBe(premier);

    rerender(vue(null));
    rerender(vue({ ...TARGET }));
    expect(champ().value).not.toBe(premier);
  });

  it('se remplace a la main', () => {
    const { rerender } = render(vue(TARGET));
    fireEvent.change(champ(), { target: { value: 'VIR-BOA-8841' } });
    rerender(vue(TARGET));
    expect(champ().value).toBe('VIR-BOA-8841');
  });

  it.each(['Virement', 'Mobile money', 'Autre'])(
    '%s: le numero propose disparait, la vraie reference est exigee',
    async (moyen) => {
      render(vue(TARGET));
      const propose = champ().value;
      await payerPar(moyen);
      expect(champ().value).toBe('');
      await payerPar('Espèces');
      expect(champ().value).toBe(propose);
    },
  );

  it('changer de moyen garde une reference ecrite a la main', async () => {
    render(vue(TARGET));
    fireEvent.change(champ(), { target: { value: 'VIR-BOA-8841' } });
    await payerPar('Virement');
    expect(champ().value).toBe('VIR-BOA-8841');
  });
});
