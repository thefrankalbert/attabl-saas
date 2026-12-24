// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import fr from '@/messages/fr-FR.json';
import en from '@/messages/en-US.json';
import { PlanCards } from '../PlanCards';

describe('PlanCards', () => {
  afterEach(cleanup);

  it.each([
    ['fr-FR', fr, 'monthly', 'Support e-mail et WhatsApp'],
    ['fr-FR', fr, 'yearly', 'Support e-mail et WhatsApp'],
    ['en-US', en, 'monthly', 'Email and WhatsApp support'],
    ['en-US', en, 'yearly', 'Email and WhatsApp support'],
  ] as const)(
    'annonce le support WhatsApp sur Starter sans cle manquante (%s, %s)',
    (locale, messages, period, support) => {
      const onError = vi.fn();
      render(
        <NextIntlClientProvider locale={locale} messages={messages} onError={onError}>
          <PlanCards effectivePeriod={period} />
        </NextIntlClientProvider>,
      );
      expect(onError).not.toHaveBeenCalled();
      const title = screen.getByRole('heading', {
        level: 3,
        name: messages.marketing.pricing.plans.starter.title,
      });
      const card = title.parentElement as HTMLElement;
      expect(within(card).getByText(support)).toBeInTheDocument();
    },
  );

  it.each([
    ['monthly', '79 000', '2 650'],
    ['yearly', '67 000', '2 250'],
  ] as const)(
    'affiche le prix au mois et le prix par jour, sans ligne de facturation (%s)',
    (period, perMonth, perDay) => {
      render(
        <NextIntlClientProvider locale="fr-FR" messages={fr}>
          <PlanCards effectivePeriod={period} />
        </NextIntlClientProvider>,
      );
      const card = screen.getByRole('heading', {
        level: 3,
        name: fr.marketing.pricing.plans.pro.title,
      }).parentElement as HTMLElement;
      const text = (card.textContent ?? '').replace(/\s/g, ' ');
      expect(text).toContain(`${perMonth}FCFA HT / mois`);
      expect(text).toContain(`${perDay} FCFA HT par jour`);
      expect(text).not.toMatch(/Facturé|804 000|au total|ne coûte que/);
    },
  );

  it('affiche chaque avantage ecrit dans les textes, ni plus ni moins', () => {
    render(
      <NextIntlClientProvider locale="fr-FR" messages={fr}>
        <PlanCards effectivePeriod="monthly" />
      </NextIntlClientProvider>,
    );
    for (const plan of Object.values(fr.marketing.pricing.plans)) {
      const card = screen.getByRole('heading', { level: 3, name: plan.title })
        .parentElement as HTMLElement;
      const shown = within(card)
        .getAllByRole('listitem')
        .map((item) => item.textContent?.trim());
      expect(shown).toEqual(Object.values(plan.features));
    }
  });
});
