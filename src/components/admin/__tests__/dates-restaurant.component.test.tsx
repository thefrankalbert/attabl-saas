// @vitest-environment happy-dom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import type { Announcement } from '@/types/admin.types';
import { buildBillingPdf, type BillingPdfLabels } from '@/lib/billing/export-pdf';

// Suite de D051: dates d'abonnement, de factures, d'annonces et jour des
// fichiers exportes. 16:00 UTC le 24 = 01:00 le 25 a Tokyo: un ecran qui lirait
// le fuseau de l'appareil (ou UTC) montrerait le 24.
const TZ = 'Asia/Tokyo';
const INSTANT = '2026-12-24T16:00:00.000Z';

const create = vi.hoisted(() => vi.fn());
const update = vi.hoisted(() => vi.fn());
vi.mock('@/app/actions/announcements', () => ({
  actionCreateAnnouncement: create,
  actionUpdateAnnouncement: update,
  actionDeleteAnnouncement: vi.fn(),
  actionToggleAnnouncementActive: vi.fn(),
}));
vi.mock('@/lib/revalidate', () => ({ revalidateMenuCache: vi.fn() }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/hooks/useBillingExport', () => ({
  useBillingExport: () => ({ pending: null, run: vi.fn() }),
}));
vi.mock('@/components/admin/AdminPageHeader', () => ({
  default: ({ actions }: { actions?: React.ReactNode }) => <div>{actions}</div>,
}));

import AnnouncementsClient from '../AnnouncementsClient';
import InvoiceHistoryClient from '../InvoiceHistoryClient';
import { CurrentPlanPanel } from '@/components/tenant/subscription/CurrentPlanPanel';
import { FrozenAccessPanel } from '@/components/tenant/subscription/FrozenAccessPanel';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <NextIntlClientProvider locale="fr-FR" messages={messages} timeZone={TZ}>
    {children}
  </NextIntlClientProvider>
);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(INSTANT), toFake: ['Date'] });
  create.mockReset().mockResolvedValue({ error: 'x' });
  update.mockReset().mockResolvedValue({ error: 'x' });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('dates au fuseau du restaurant', () => {
  it('abonnement: prochaine echeance', () => {
    const plan = render(
      <CurrentPlanPanel
        plan="pro"
        status="trial"
        periodEnd={INSTANT}
        billingInterval="monthly"
        hasSubscription={false}
        canOpenPortal={false}
        isBillingLoading={false}
        onManageBilling={() => {}}
      />,
      { wrapper },
    );
    expect(plan.container.textContent).toContain('25 décembre 2026');
  });

  it('abonnement gele: fin de la fenetre d export', () => {
    const gel = render(<FrozenAccessPanel trialEnded exportUntil={INSTANT} />, { wrapper });
    expect(gel.container.textContent).toContain('25 décembre');
  });

  it('factures', async () => {
    const s = Date.parse(INSTANT) / 1000;
    const facture = {
      id: 'in_1',
      number: 'F-1',
      status: 'paid',
      amount_paid: 1000,
      amount_due: 1000,
      currency: 'xof',
      created: s,
      period_start: s,
      period_end: s,
      hosted_invoice_url: null,
      invoice_pdf: null,
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ invoices: [facture] })));
    const { container } = render(<InvoiceHistoryClient hasStripeCustomer />, { wrapper });
    await waitFor(() => expect(container.textContent).toContain('25 déc. 2026'));
    expect(container.textContent).not.toContain('24 déc. 2026');
  });

  it('nom du PDF exporte', async () => {
    const labels: BillingPdfLabels = {
      title: 'Carte',
      generatedOn: '',
      count: '',
      truncated: '',
      footer: '',
      totalLabel: '',
      yes: '',
      no: '',
      columns: {
        order: '',
        date: '',
        status: '',
        payment: '',
        method: '',
        subtotal: '',
        tip: '',
        total: '',
        item: '',
        category: '',
        description: '',
        price: '',
        available: '',
      },
      status: String,
      payment: String,
      method: String,
    };
    const data = {
      rows: [],
      truncated: false,
      currency: 'XOF',
      restaurantName: 'Resto',
      basename: 'resto-carte',
    };
    const { filename } = await buildBillingPdf('menu', data, labels, 'fr-FR', TZ);
    expect(filename).toBe('resto-carte-20261225.pdf');
  });
});

describe('annonces au fuseau du restaurant', () => {
  const minuit = '2026-12-24T15:00:00.000Z'; // 25/12 a 00:00 a Tokyo
  const annonce = {
    id: 'a1',
    title: 'Noel',
    description: null,
    start_date: minuit,
    end_date: minuit,
    is_active: true,
  } as unknown as Announcement;
  const ouvrir = (liste: Announcement[]) =>
    render(<AnnouncementsClient tenantId="t1" tenantSlug="r" initialAnnouncements={liste} />, {
      wrapper,
    });

  it('affichage: le jour du restaurant', () => {
    expect(ouvrir([annonce]).container.textContent).toContain('25/12/2026- 25/12/2026');
  });

  it('nouvelle annonce: aujourd hui, enregistre a 00:00 chez le restaurant', async () => {
    ouvrir([annonce]);
    fireEvent.click(screen.getByRole('button', { name: 'Nouvelle annonce' }));
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'Menu du jour' } });
    fireEvent.click(screen.getByRole('button', { name: messages.announcements.publish }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0][1]).toMatchObject({ start_date: minuit, end_date: null });
  });

  it('ouvrir puis enregistrer ne deplace pas les dates', async () => {
    ouvrir([annonce]);
    fireEvent.click(screen.getByRole('button', { name: messages.common.edit }));
    fireEvent.click(screen.getByRole('button', { name: messages.common.save }));
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0][2]).toMatchObject({ start_date: minuit, end_date: minuit });
  });
});
