import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// Les traductions rendent leur cle: la cle d'une reponse doit sortir dans le HTML.
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/app/(marketing)/contact/ContactForm', () => ({ ContactForm: () => null }));
// Sans JSON-LD: seul le texte de la page compte.
vi.mock('@/components/shared/JsonLd', () => ({ JsonLd: () => null }));

import ContactPage from '@/app/(marketing)/contact/page';
import { FaqSection } from '@/app/(marketing)/pricing/_components/FaqSection';
import SupportPage from '@/app/(marketing)/support/page';
import { FAQ_KEYS } from '@/app/(marketing)/pricing/pricing-data';

const numbered = (n: number, key: (i: number) => string) =>
  Array.from({ length: n }, (_, i) => key(i + 1));

describe('reponses de FAQ declarees en JSON-LD', () => {
  it.each([
    ['/pricing', async () => <FaqSection />, FAQ_KEYS.map((k: string) => `faq.items.${k}.answer`)],
    ['/support', () => SupportPage(), numbered(6, (i) => `faq.items.q${i}.a`)],
    ['/contact', async () => <ContactPage />, numbered(3, (i) => `faq.q${i}.a`)],
  ])('%s les sert dans le HTML, repliees', async (_page, render, answers) => {
    const html = renderToStaticMarkup(await render());

    for (const answer of answers) expect(html).toContain(`>${answer}</div>`);
    expect(html).not.toContain('data-state="open"');
    expect(html.match(/<div data-state="closed"[^>]*role="region"/g)).toHaveLength(answers.length);
  });
});
