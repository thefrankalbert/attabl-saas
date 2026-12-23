import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { jsPDF } from 'jspdf';
import type { SupabaseClient } from '@supabase/supabase-js';

// Le VRAI lecteur PDF tourne ici. Les autres tests le remplacent, et n'ont donc
// pas vu qu'il ajoute "-- 1 of 1 --" a chaque page: un scan passait pour du
// texte et n'etait jamais refuse.

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
const createMessage = vi.hoisted(() =>
  vi.fn(async () => ({ content: [{ type: 'text', text: '[]' }], stop_reason: 'end_turn' })),
);
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { create: createMessage };
  },
}));

import { createPdfImportService } from '../pdf-import.service';

const service = () => createPdfImportService({} as SupabaseClient);
const image = `data:image/png;base64,${readFileSync('public/avatars/ab.png').toString('base64')}`;

function pdf(pages: number, draw: (doc: jsPDF, page: number) => void): Buffer {
  const doc = new jsPDF();
  for (let page = 1; page <= pages; page += 1) {
    if (page > 1) doc.addPage();
    draw(doc, page);
  }
  return Buffer.from(doc.output('arraybuffer'));
}

describe('extractFromPdf avec de vrais PDF', () => {
  // Vitest lit les PDF sans construire l'application: il ne voit pas qu'elle les
  // refuse tous si le lecteur est empaquete. Cette ligne de configuration compte.
  it('le lecteur PDF reste hors du paquet construit', () => {
    const config = readFileSync('next.config.mjs', 'utf8');
    expect(config).toMatch(/serverExternalPackages: \[.*'pdf-parse', '@napi-rs\/canvas'.*\]/);
  });

  beforeEach(() => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'test');
    createMessage.mockClear();
  });

  it.each([1, 3])('scan de %i page(s): refuse, rien ne part au modele', async (pages) => {
    const scan = pdf(pages, (doc) => doc.addImage(image, 'PNG', 10, 10, 100, 100));
    await expect(service().extractFromPdf(scan, 'XOF')).rejects.toMatchObject({
      details: { reason: 'scan' },
    });
    expect(createMessage).not.toHaveBeenCalled();
  });

  it('temoin: une carte en texte est lue, avec toutes ses pages', async () => {
    const carte = pdf(2, (doc, page) => doc.text(`Poulet braise ${page} 4500 FCFA`, 10, 20));
    const result = await service().extractFromPdf(carte, 'XOF');
    expect(result.pageCount).toBe(2);
    const [call] = createMessage.mock.calls as unknown as [[{ messages: { content: string }[] }]];
    expect(call[0].messages[0].content).toContain('Poulet braise 1 4500 FCFA');
    expect(call[0].messages[0].content).toContain('Poulet braise 2 4500 FCFA');
  });

  it('fichier abime: refuse comme illisible', async () => {
    await expect(service().extractFromPdf(Buffer.from('pas un pdf'), 'XOF')).rejects.toMatchObject({
      details: { reason: 'unreadable' },
    });
  });
});
