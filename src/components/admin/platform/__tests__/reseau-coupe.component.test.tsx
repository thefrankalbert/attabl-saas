// @vitest-environment happy-dom
import { Component, useTransition, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { toast } from 'sonner';
import {
  actionGetManualSubscriptionState,
  actionManualActivateSubscription,
} from '@/app/actions/mobile-money-admin';
import { Button } from '@/components/ui/button';
import messages from '@/messages/fr-FR.json';
import type { BetaFeedbackRow } from '@/services/beta-feedback.service';
import type { MobileMoneyReview } from '@/services/mobile-money-review.service';
import type { PlatformTenantRow } from '@/types/platform-admin.types';
import { BetaFeedbackDetail } from '../beta-feedback/BetaFeedbackDetail';
import { ManualSubscriptionDialog } from '../ManualSubscriptionDialog';
import { MobileMoneyTab } from '../MobileMoneyTab';
import { PlatformSettingsPanel } from '../PlatformSettingsPanel';
import { useActivationResend } from '../use-activation-resend';
import { useServeur } from '../use-serveur';

const { coupe } = vi.hoisted(() => ({
  coupe: () => vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/app/actions/mfa', () => ({ actionVerifyMfaCode: vi.fn() }));
vi.mock('@/app/actions/mobile-money-admin', () => ({
  actionDecideMobileMoneyPayment: coupe(),
  actionSetMobileMoneyBalance: coupe(),
  actionGetManualSubscriptionState: coupe(),
  actionManualActivateSubscription: coupe(),
}));
vi.mock('@/app/actions/platform-admin', () => ({
  actionUpdateSupportContact: coupe(),
  actionResendActivation: coupe(),
}));
vi.mock('@/app/actions/beta-feedback', () => ({ actionUpdateBetaFeedback: coupe() }));

/** Ce que fait la page d'erreur de l'application : tout l'ecran disparait. */
class PageErreur extends Component<{ children: ReactNode }, { perdu: boolean }> {
  state = { perdu: false };
  static getDerivedStateFromError() {
    return { perdu: true };
  }
  render() {
    return this.state.perdu ? <p>ecran perdu</p> : this.props.children;
  }
}

const montrer = (vue: ReactNode) =>
  render(
    <NextIntlClientProvider locale="fr-FR" timeZone="UTC" messages={messages}>
      <PageErreur>{vue}</PageErreur>
    </NextIntlClientProvider>,
  );
const bouton = (name: string | RegExp) => screen.findByRole('button', { name });
const cliquer = async (name: string | RegExp) => userEvent.click(await bouton(name));

const INCONNU = messages.admin.platform.sansReponse;

/** L'ecran est toujours la, et rien ne pretend que le geste a echoue ou reussi. */
async function resultatInconnu() {
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(INCONNU));
  expect(toast.success).not.toHaveBeenCalled();
  expect(screen.queryByText('ecran perdu')).toBeNull();
}

const REVUE: MobileMoneyReview = {
  items: [
    {
      id: 'p1',
      restaurant: 'Resto',
      plan: 'pro',
      billingInterval: 'monthly',
      expected: 79000,
      received: 79000,
      transactionRef: 'PP1',
      payerMsisdn: '70000000',
      smsPayerMsisdn: null,
      status: 'needs_review',
      reason: 'a_verifier',
      freezeReason: null,
      hasSms: true,
      createdAt: '2027-01-01T00:00:00Z',
    },
  ],
  devices: [{ deviceId: 'd1', lastPingAt: null, lastSmsAt: null, balanceSet: false }],
  orphanSms: [],
  autoConfirmed30d: 0,
  balanceKeyConfigured: true,
};

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => undefined));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('reseau coupe pendant un geste de la console', () => {
  const paiements = <MobileMoneyTab review={REVUE} renderedAt="2027-01-01T00:00:00Z" />;

  it('Orange Money, confirmer : la fenetre reste, le resultat est dit inconnu', async () => {
    montrer(paiements);
    await userEvent.click((await screen.findAllByRole('button', { name: 'Confirmer' }))[0]);
    await cliquer('Confirmer et prolonger');
    await resultatInconnu();
    expect(screen.getByRole('dialog')).toHaveTextContent('Confirmer Resto');
  });

  it('Orange Money, refuser : la fenetre reste, le resultat est dit inconnu', async () => {
    montrer(paiements);
    await userEvent.click((await screen.findAllByRole('button', { name: 'Refuser' }))[0]);
    await cliquer('Refuser');
    await resultatInconnu();
    expect(screen.getByRole('dialog')).toHaveTextContent('Refuser Resto');
  });

  it('Orange Money, solde : la somme tapee reste', async () => {
    montrer(paiements);
    await cliquer('Saisir le solde réel');
    await userEvent.type(screen.getByLabelText('Solde (FCFA)'), '125000');
    await cliquer('Enregistrer le solde');
    await resultatInconnu();
    expect(screen.getByLabelText('Solde (FCFA)')).toHaveValue('125000');
  });

  it('numero du support : le numero tape reste', async () => {
    montrer(<PlatformSettingsPanel supportPhone="" />);
    await userEvent.type(screen.getByRole('textbox'), '+22670000000');
    await cliquer(messages.admin.platform.settings.save);
    await resultatInconnu();
    expect(screen.getByRole('textbox')).toHaveValue('+22670000000');
  });

  it('renvoyer le lien : la console reste', async () => {
    function Fiche() {
      const [, startTransition] = useTransition();
      const { reverifiable } = useServeur();
      const { resendActivation, linkDialog } = useActivationResend(reverifiable, startTransition);
      return (
        <>
          <Button onClick={() => resendActivation({ id: 'a', name: 'Resto' } as PlatformTenantRow)}>
            Renvoyer
          </Button>
          {linkDialog}
        </>
      );
    }
    montrer(<Fiche />);
    await cliquer('Renvoyer');
    await resultatInconnu();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('retour de la beta : la fiche ouverte reste', async () => {
    const row = {
      id: 'r1',
      created_at: '2027-01-01T00:00:00Z',
      prenom: 'Awa',
      type_commerce: 'restaurant',
      type_retour: 'idee',
      titre: 'Une idee',
      description: 'Detail',
      importance: null,
      recontact: false,
      whatsapp: null,
      statut: 'nouveau',
      note_interne: 'ma note',
      traite_le: null,
    } as unknown as BetaFeedbackRow;
    montrer(<BetaFeedbackDetail row={row} onClose={vi.fn()} />);
    await cliquer(messages.admin.platform.betaFeedback.save);
    await resultatInconnu();
    expect(screen.getByDisplayValue('ma note')).toBeInTheDocument();
  });
});

describe('reseau coupe pendant un paiement saisi a la main', () => {
  function Fenetre() {
    const { reverifiable } = useServeur();
    return (
      <ManualSubscriptionDialog
        target={{ id: '11111111-1111-4111-8111-111111111111', name: 'Resto', currency: 'XOF' }}
        onClose={vi.fn()}
        reverifiable={reverifiable}
      />
    );
  }

  it('lecture de l abonnement : dite ratee, jamais en cours pour toujours', async () => {
    montrer(<Fenetre />);
    expect(await screen.findByText('Abonnement illisible.')).toBeInTheDocument();
    expect(screen.queryByText("Lecture de l'abonnement...")).toBeNull();
  });

  it('enregistrement : resultat inconnu, a verifier, meme reference gardee', async () => {
    vi.mocked(actionGetManualSubscriptionState).mockResolvedValueOnce({
      state: {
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
      },
    });
    Object.assign(Element.prototype, {
      hasPointerCapture: () => false,
      setPointerCapture: () => undefined,
      releasePointerCapture: () => undefined,
      scrollIntoView: () => undefined,
    });
    montrer(<Fenetre />);
    await screen.findByText('Statut actuel :');
    await userEvent.click(screen.getByRole('combobox', { name: 'Moyen de paiement' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Virement' }));
    fireEvent.change(screen.getByLabelText('Montant reçu'), { target: { value: '79000' } });
    const reference = () => screen.getByLabelText('Référence du reçu');
    fireEvent.change(reference(), { target: { value: 'VIR-0001' } });
    await cliquer("Vérifier avant d'activer");
    await cliquer("Confirmer l'activation");
    expect(
      await screen.findByText(/impossible de savoir si le paiement est enregistré/),
    ).toBeInTheDocument();
    expect(actionManualActivateSubscription).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Activation impossible.')).toBeNull();
    expect(reference()).toHaveValue('VIR-0001');
  });
});
