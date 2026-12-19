// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import { SubscriptionManager } from '../SubscriptionManager';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <NextIntlClientProvider locale="fr-FR" messages={messages}>
    {children}
  </NextIntlClientProvider>
);

const baseTenant = {
  id: 't1',
  subscription_current_period_end: '2026-12-01T00:00:00Z',
  billing_interval: 'monthly',
};

describe('SubscriptionManager - paiement par carte ferme', () => {
  it('sans carte ni Orange Money: aucun bouton de paiement, la page renvoie au contact', () => {
    render(
      <SubscriptionManager
        tenant={{
          ...baseTenant,
          subscription_plan: 'starter',
          subscription_status: 'trial',
          trial_ends_at: '2026-12-01T00:00:00Z',
        }}
        siteSlug="demo"
        canPay
        cardPaymentOpen={false}
      />,
      { wrapper },
    );
    expect(screen.queryByRole('button', { name: "S'abonner à Starter" })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Passer à/ })).not.toBeInTheDocument();
    expect(
      screen.getByText('Pour payer votre abonnement, contactez-nous. Prix hors taxes.'),
    ).toBeInTheDocument();
  });

  it('avec Orange Money, les boutons restent meme si la carte est fermee', () => {
    render(
      <SubscriptionManager
        tenant={{ ...baseTenant, subscription_plan: 'starter', subscription_status: 'frozen' }}
        siteSlug="demo"
        canPay
        cardPaymentOpen={false}
        orangeMoneyNumber="70000000"
      />,
      { wrapper },
    );
    expect(
      screen.getAllByRole('button', { name: /Passer à|S'abonner|Payer/ }).length,
    ).toBeGreaterThan(0);
  });

  it('abonne Stripe avec Orange Money et carte fermee: aucun bouton (le changement passe par la carte)', () => {
    render(
      <SubscriptionManager
        tenant={{
          ...baseTenant,
          subscription_plan: 'starter',
          subscription_status: 'active',
          stripe_subscription_id: 'sub_1',
        }}
        siteSlug="demo"
        canPay
        cardPaymentOpen={false}
        orangeMoneyNumber="70000000"
      />,
      { wrapper },
    );
    expect(screen.queryByRole('button', { name: /Passer à|S'abonner|Payer/ })).toBeNull();
  });

  // Le webhook ignore le mode test en production: une resiliation faite dans le
  // portail Stripe ne serait jamais repercutee. Le portail ferme avec la carte.
  it('abonne Stripe, carte fermee: pas de bouton vers le portail de facturation', () => {
    const tenant = {
      ...baseTenant,
      subscription_plan: 'pro',
      subscription_status: 'active',
      stripe_subscription_id: 'sub_1',
    };
    const portail = messages.admin.subscription.manageBilling;
    const { unmount } = render(
      <SubscriptionManager tenant={tenant} siteSlug="demo" canPay cardPaymentOpen={false} />,
      { wrapper },
    );
    expect(screen.queryByRole('button', { name: portail })).toBeNull();
    unmount();

    // Temoin: carte ouverte, le bouton revient.
    render(<SubscriptionManager tenant={tenant} siteSlug="demo" canPay />, { wrapper });
    expect(screen.getByRole('button', { name: portail })).toBeInTheDocument();
  });
});

describe('SubscriptionManager - choix de formule', () => {
  it('recommande Pro a un restaurant en essai Starter et le laisse payer Starter', () => {
    render(
      <SubscriptionManager
        tenant={{
          ...baseTenant,
          subscription_plan: 'starter',
          subscription_status: 'trial',
          trial_ends_at: '2026-12-01T00:00:00Z',
        }}
        siteSlug="demo"
        canPay
      />,
      { wrapper },
    );
    expect(screen.getByText('Le plus populaire')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "S'abonner à Starter" })).toBeEnabled();
    expect(screen.getByText('Tout Starter, plus :')).toBeInTheDocument();
    expect(screen.getByText('Tout Pro, plus :')).toBeInTheDocument();
  });

  it('ne recommande pas Pro, formule inferieure, a un client Business', () => {
    render(
      <SubscriptionManager
        tenant={{ ...baseTenant, subscription_plan: 'business', subscription_status: 'active' }}
        siteSlug="demo"
        canPay
      />,
      { wrapper },
    );
    expect(screen.queryByText('Le plus populaire')).not.toBeInTheDocument();
  });

  // Audit regression M2: le gerant ouvre la page (niveau borne) mais les routes
  // de paiement exigent `billing.manage` entier. Aucun bouton ne doit y mener.
  it('sans billing.manage entier (gerant): ni formule a choisir ni portail, une phrase le dit', () => {
    const tenant = {
      ...baseTenant,
      subscription_plan: 'pro',
      subscription_status: 'active',
      stripe_subscription_id: 'sub_123',
    };
    const { unmount } = render(
      <SubscriptionManager tenant={tenant} siteSlug="demo" canPay={false} />,
      { wrapper },
    );
    expect(screen.getByText(messages.admin.subscription.ownerPaysOnly)).toBeInTheDocument();
    expect(screen.queryByText("Changer d'offre")).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    // La formule en cours reste lisible.
    expect(screen.getByText('Pro')).toBeInTheDocument();
    unmount();

    // Temoin: le proprietaire voit les gestes de paiement.
    render(<SubscriptionManager tenant={tenant} siteSlug="demo" canPay />, { wrapper });
    expect(screen.queryByText(messages.admin.subscription.ownerPaysOnly)).toBeNull();
    expect(screen.getByText("Changer d'offre")).toBeInTheDocument();
    expect(screen.getAllByRole('button').length).toBeGreaterThan(0);
  });

  it('ne pousse jamais un client Pro abonne vers une autre formule', () => {
    render(
      <SubscriptionManager
        tenant={{
          ...baseTenant,
          subscription_plan: 'pro',
          subscription_status: 'active',
          stripe_subscription_id: 'sub_123',
        }}
        siteSlug="demo"
        canPay
      />,
      { wrapper },
    );
    expect(screen.queryByText('Le plus populaire')).not.toBeInTheDocument();
    // Abonne Stripe: sa formule actuelle reste verrouillee.
    expect(screen.getByRole('button', { name: 'Votre offre actuelle' })).toBeDisabled();
  });
});
