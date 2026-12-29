// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import {
  actionGetManualSubscriptionState,
  actionManualActivateSubscription,
} from '@/app/actions/mobile-money-admin';
import type { ManualSubscriptionState } from '@/services/manual-subscription.service';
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

async function choisir(champ: string, option: string) {
  await userEvent.click(screen.getByRole('combobox', { name: champ }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
}
const payerPar = (moyen: string) => choisir('Moyen de paiement', moyen);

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
    expect(champ().value, 'rien avant de choisir le moyen').toBe('');
    await payerPar('Espèces');
    const premier = champ().value;
    expect(premier).toMatch(/^ATTABL-\d{8}-[A-HJ-NP-Z2-9]{6}$/);

    rerender(vue(TARGET));
    await screen.findByText('hors sujet');
    expect(champ().value).toBe(premier);

    rerender(vue(null));
    rerender(vue({ ...TARGET }));
    expect(champ().value).toBe('');
    await payerPar('Espèces');
    expect(champ().value).toMatch(/^ATTABL-/);
    expect(champ().value).not.toBe(premier);
  });

  it('se remplace a la main', () => {
    const { rerender } = render(vue(TARGET));
    fireEvent.change(champ(), { target: { value: 'VIR-BOA-8841' } });
    rerender(vue(TARGET));
    expect(champ().value).toBe('VIR-BOA-8841');
  });

  it.each(['Virement', 'Chèque', 'Mobile money', 'Autre'])(
    '%s: le numero propose disparait, la vraie reference est exigee',
    async (moyen) => {
      render(vue(TARGET));
      await payerPar('Espèces');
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
    for (const moyen of ['Virement', 'Espèces', 'Autre', 'Espèces', 'Mobile money']) {
      await payerPar(moyen);
      expect(champ().value, moyen).toBe('VIR-BOA-8841');
    }
  });
});

const PAID: ManualSubscriptionState = {
  status: 'active',
  plan: 'pro',
  periodEnd: '2027-02-01T09:00:00+00:00',
  trialEndsAt: null,
  waitStart: null,
  periodPaid: true,
  anchorDay: 1,
  freezeReason: null,
  hasStripeSubscription: false,
  paidBy: 'manual',
  history: [],
};
const TRIAL: ManualSubscriptionState = {
  ...PAID,
  status: 'trial',
  plan: 'starter',
  periodEnd: null,
  periodPaid: false,
  anchorDay: null,
  trialEndsAt: '2027-02-01T09:00:00+00:00',
  paidBy: null,
};

async function open(state: ManualSubscriptionState) {
  vi.mocked(actionGetManualSubscriptionState).mockResolvedValueOnce({ state });
  render(vue(TARGET));
  await screen.findByText('Statut actuel :');
}

const plan = () => screen.getByRole('combobox', { name: 'Formule' });

function fill(amount: string) {
  fireEvent.change(screen.getByLabelText('Montant reçu'), { target: { value: amount } });
  fireEvent.change(champ(), { target: { value: 'VIR-0001' } });
  fireEvent.click(screen.getByRole('button', { name: "Vérifier avant d'activer" }));
}

async function verify(amount: string) {
  await payerPar('Virement');
  fill(amount);
}

const confirm = () => screen.findByRole('button', { name: "Confirmer l'activation" });
const planChange = () => screen.queryByText(/La formule change/);
const priceWarning = () => screen.queryByText(/Le montant diffère/);

it('especes choisies apres une verification : l ancien message disparait', async () => {
  render(vue(TARGET));
  fireEvent.click(screen.getByRole('button', { name: "Vérifier avant d'activer" }));
  expect(await screen.findByText(/^6 à 40 caractères/)).toBeInTheDocument();
  await payerPar('Espèces');
  expect(champ().value).toMatch(/^ATTABL-/);
  expect(screen.queryByText(/^6 à 40 caractères/)).toBeNull();
});

describe('ManualSubscriptionDialog: formule', () => {
  beforeEach(() => {
    vi.mocked(actionManualActivateSubscription).mockReset();
    vi.mocked(actionManualActivateSubscription).mockResolvedValue({ success: true });
  });

  it.each([
    ['paye a la main', PAID],
    ['paye par Orange Money puis gele', { ...PAID, paidBy: 'orange_money', status: 'frozen' }],
    ['paye par carte', { ...PAID, paidBy: null, hasStripeSubscription: true }],
  ])('%s : sa formule est proposee et part telle quelle', async (_, state) => {
    await open(state);
    await waitFor(() => expect(plan()).toHaveTextContent('Pro'));
    await verify('79000');
    fireEvent.click(await confirm());
    expect(planChange()).toBeNull();
    expect(priceWarning()).toBeNull();
    await waitFor(() =>
      expect(actionManualActivateSubscription).toHaveBeenCalledWith(
        expect.objectContaining({ plan: 'pro', amount: 79000 }),
      ),
    );
  });

  it.each([
    ['en essai', TRIAL],
    ['essai termine', { ...TRIAL, status: 'frozen', freezeReason: 'trial_expired' }],
  ])('jamais paye, %s : aucune formule choisie, le champ est obligatoire', async (_, state) => {
    await open(state);
    expect(plan()).toHaveTextContent('Choisir');
    await verify('39000');
    expect(await screen.findByText('Choisissez la formule payée')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Confirmer l'activation" })).toBeNull();

    await choisir('Formule', 'Starter');
    await verify('39000');
    await confirm();
    expect(planChange(), 'premier paiement : rien ne change').toBeNull();
  });

  it('formule changee : ancienne et nouvelle affichees, sans bloquer', async () => {
    await open(PAID);
    await waitFor(() => expect(plan()).toHaveTextContent('Pro'));
    await choisir('Formule', 'Starter');
    await verify('39000');
    const button = await confirm();
    expect(planChange()).toHaveTextContent("Pro jusqu'ici, Starter après confirmation");
    expect(priceWarning(), 'le montant est celui de Starter').toBeNull();
    expect(button).toBeEnabled();
  });

  it('montant different du tarif : averti, sans bloquer', async () => {
    await open(PAID);
    await waitFor(() => expect(plan()).toHaveTextContent('Pro'));
    await verify('50000');
    expect(await confirm()).toBeEnabled();
    expect(priceWarning()).toHaveTextContent('tarif Pro');
    expect(planChange()).toBeNull();
  });

  it('moyen de paiement jamais choisi : rien ne part', async () => {
    await open(PAID);
    await waitFor(() => expect(plan()).toHaveTextContent('Pro'));
    expect(screen.getByRole('combobox', { name: 'Moyen de paiement' })).toHaveTextContent(
      'Choisir',
    );
    fill('79000');
    expect(await screen.findByText('Choisissez le moyen de paiement reçu')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Confirmer l'activation" })).toBeNull();
  });
});
