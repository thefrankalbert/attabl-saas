// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import frMessages from '@/messages/fr-FR.json';
import enMessages from '@/messages/en-US.json';
import { SegmentFamilyProvider } from '@/contexts/SegmentFamilyContext';

const establishment = { current: 'retail' };

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

import { SupportGuides } from '../SupportGuides';
import { SupportFAQ } from '../SupportFAQ';

/** Texte de toute l'aide: un seul panneau reste ouvert a la fois, donc on les ouvre un par un. */
function renderHelp(locale: 'fr-FR' | 'en-US'): string {
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'fr-FR' ? frMessages : enMessages}>
      <SegmentFamilyProvider establishmentType={establishment.current}>
        <SupportGuides basePath="/sites/demo/admin" />
        <SupportFAQ />
      </SegmentFamilyProvider>
    </NextIntlClientProvider>,
  );
  let text = '';
  for (const trigger of screen.getAllByRole('button')) {
    fireEvent.click(trigger);
    text += document.body.textContent ?? '';
  }
  return text;
}

describe('aide: les mots du metier suivent le segment, aucune cle brute ne s affiche', () => {
  for (const locale of ['fr-FR', 'en-US'] as const) {
    it(`boutique, ${locale}: termes de l'article, pas du plat, et aucun parametre manquant`, () => {
      establishment.current = 'retail';
      const text = renderHelp(locale);
      expect(text).toContain(locale === 'fr-FR' ? 'Articles' : 'Products');
      expect(text).not.toMatch(/adminSupport|guides\.|faq\./);
      expect(text).not.toContain('{');
      // Temoin negatif: le mot du restaurant n'apparait plus dans l'aide d'une boutique.
      expect(text).not.toMatch(/Plats|Dishes|Cuisine \(KDS\)|Kitchen \(KDS\)/);
    });
  }

  it('temoin: un restaurant garde ses plats', () => {
    establishment.current = 'restaurant';
    expect(renderHelp('fr-FR')).toContain('Plats');
  });
});
