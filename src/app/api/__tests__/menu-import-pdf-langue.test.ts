import { beforeEach, describe, expect, it, vi } from 'vitest';
import fr from '@/messages/fr-FR.json';
import en from '@/messages/en-US.json';

/**
 * Les refus de l'import PDF s'affichent dans la langue de l'interface et disent
 * quoi faire. Route + service reels ; lecteur PDF et modele remplaces.
 */

const state = vi.hoisted(() => ({
  locale: 'fr',
  failRead: false,
  pdfText: '',
  stopReason: 'end_turn',
  allowed: true,
}));

vi.mock('next-intl/server', async () => {
  const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl');
  return {
    getTranslations: async (namespace: string) =>
      createTranslator({
        locale: state.locale,
        messages: (state.locale === 'fr' ? fr : en) as unknown as Record<string, never>,
        namespace: namespace as never,
      }),
  };
});
vi.mock('pdf-parse', () => ({
  PDFParse: class {
    static setWorker() {}
    async getText() {
      if (state.failRead) throw new Error('corrupt pdf');
      return { text: state.pdfText, pages: [{}] };
    }
    async destroy() {}
  },
}));
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = {
      create: async () => ({
        content: [{ type: 'text', text: '[]' }],
        stop_reason: state.stopReason,
      }),
    };
  },
}));
vi.mock('@/lib/billing/assert-tenant-serving', () => ({
  assertTenantServing: vi.fn(async () => undefined),
}));
vi.mock('@/lib/csrf', () => ({ verifyOrigin: vi.fn(() => null) }));
vi.mock('@/lib/rate-limit', () => ({
  pdfImportLimiter: { check: vi.fn(async () => ({ success: state.allowed })) },
  getClientIp: vi.fn(() => '127.0.0.1'),
}));
vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock('@/services/plan-enforcement.service', () => ({
  createPlanEnforcementService: vi.fn(() => ({ canAddItems: vi.fn(async () => undefined) })),
}));
vi.mock('@/lib/auth/get-session', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/auth/get-session')>('@/lib/auth/get-session');
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.eq = () => chain;
  chain.single = async () => ({ data: { id: 't1', currency: 'XAF' }, error: null });
  chain.maybeSingle = async () => ({ data: { id: 'm1' } });
  return {
    ...actual,
    getAuthenticatedUserWithTenant: async () => ({
      tenantId: 't1',
      supabase: { from: () => chain },
    }),
  };
});

import { POST } from '../menu-import-pdf/route';

async function send(fields: Record<string, string | File>) {
  const fd = new FormData();
  fd.append('menuId', 'm1');
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  const res = await POST(
    new Request('http://localhost/api/menu-import-pdf', { method: 'POST', body: fd }),
  );
  return { status: res.status, error: ((await res.json()) as { error: string }).error };
}

const pdf = () => new File(['%PDF'], 'carte.pdf', { type: 'application/pdf' });
const extract = () => send({ action: 'extract', file: pdf() });
const item = (price: number) =>
  send({ action: 'import', items: JSON.stringify([{ category: 'Plats', name: 'Riz', price }]) });

const cases: Array<
  [string, () => void, () => ReturnType<typeof send>, number, { fr: string; en: string }]
> = [
  [
    'scan',
    () => (state.pdfText = ''),
    extract,
    400,
    {
      fr: 'Ce PDF est une photo ou un scan : nous ne pouvons pas lire le texte. Importez votre carte avec "Importer Excel", ou ajoutez vos plats à la main avec "Ajouter un article".',
      en: 'This PDF is a photo or a scan: we cannot read its text. Import your menu with "Import Excel", or add your dishes by hand with "Add item".',
    },
  ],
  [
    'illisible',
    () => (state.failRead = true),
    extract,
    400,
    { fr: 'enregistrez-le à nouveau en PDF', en: 'save it as a PDF again' },
  ],
  [
    'trop long',
    () => (state.stopReason = 'max_tokens'),
    extract,
    400,
    { fr: 'Coupez le PDF en plusieurs fichiers', en: 'Split the PDF into several files' },
  ],
  [
    'fichier absent',
    () => {},
    () => send({ action: 'extract' }),
    400,
    { fr: 'Choisissez votre PDF', en: 'Choose your PDF' },
  ],
  [
    'trop gros',
    () => {},
    () =>
      send({
        action: 'extract',
        file: new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'carte.pdf'),
      }),
    400,
    { fr: 'dépasse 10 Mo', en: 'over 10 MB' },
  ],
  [
    'mauvais format',
    () => {},
    () => send({ action: 'extract', file: new File(['x'], 'carte.docx') }),
    400,
    { fr: "n'est pas un PDF", en: 'is not a PDF' },
  ],
  [
    'article sans prix',
    () => {},
    () => item(0),
    400,
    { fr: 'ajoutez-le à la main', en: 'add it by hand' },
  ],
  [
    'prix trop eleve',
    () => {},
    () => item(100_000_000),
    400,
    { fr: 'Prix trop élevé', en: 'Price too high' },
  ],
  [
    'prix refuse par la devise',
    () => {},
    () => item(12.5),
    400,
    { fr: 'Riz : centimes impossibles', en: 'Riz: CFA francs have no cents' },
  ],
  [
    'trop de requetes',
    () => (state.allowed = false),
    extract,
    429,
    { fr: 'Attendez une minute', en: 'Wait a minute' },
  ],
];

describe.each(['fr', 'en'] as const)('refus de l import PDF en %s', (locale) => {
  beforeEach(() => {
    process.env.ANTHROPIC_API_KEY = 'test';
    Object.assign(state, {
      locale,
      failRead: false,
      pdfText: 'Carte du restaurant\nPoulet DG 4500',
      stopReason: 'end_turn',
      allowed: true,
    });
  });

  it.each(cases)('%s', async (_label, arrange, act, status, expected) => {
    arrange();
    const res = await act();
    expect(res.status).toBe(status);
    expect(res.error).toContain(expected[locale]);
  });
});
