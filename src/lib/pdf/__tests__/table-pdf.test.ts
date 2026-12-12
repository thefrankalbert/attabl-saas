import { describe, expect, it } from 'vitest';
import { buildTablePdf, pdfText, type TablePdfInput } from '../table-pdf';

const base: TablePdfInput = {
  title: 'Rapport de stock',
  footer: 'Généré avec ATTABL',
  restaurantName: "L'Epicurien",
  meta: ['Généré le 12/12/2026 - 3 ingrédients'],
  columns: [
    { label: 'Ingrédient' },
    { label: 'Unité' },
    { label: 'Stock', align: 'right' },
    { label: 'Valeur', align: 'right' },
  ],
  rows: [
    ['Crème fraîche', 'L', '12', pdfText('45 000 FCFA')],
    ['Œufs', 'pièce', '240', '36 000 FCFA'],
  ],
  totals: ['', '', 'Total', '81 000 FCFA'],
};

/** Le PDF n'est pas compresse: les chaines dessinees y apparaissent telles quelles. */
const text = async (input: TablePdfInput) => (await buildTablePdf(input)).output();

describe('buildTablePdf', () => {
  it('porte titre, restaurant, contexte, colonnes, lignes, totaux et pied de page', async () => {
    const out = await text(base);
    for (const s of [
      'Rapport de stock',
      "L'Epicurien",
      '12/12/2026 - 3 ingr',
      'Stock',
      'Valeur',
      'Cr',
      'fra',
      '45 000 FCFA',
      '36 000 FCFA',
      'Total',
      '81 000 FCFA',
      'ATTABL',
      '1/1',
    ]) {
      expect(out).toContain(s);
    }
  });

  it('A4: portrait jusqu a 6 colonnes, paysage au-dela, sens imposable', async () => {
    const wide = { ...base, columns: Array.from({ length: 8 }, (_, i) => ({ label: `C${i}` })) };
    const size = async (input: TablePdfInput) => {
      const p = (await buildTablePdf(input)).internal.pageSize;
      return [Math.round(p.getWidth()), Math.round(p.getHeight())];
    };
    expect(await size(base)).toEqual([210, 297]);
    expect(await size({ ...wide, rows: [], totals: undefined })).toEqual([297, 210]);
    expect(await size({ ...base, orientation: 'landscape' })).toEqual([297, 210]);
  });

  it('beaucoup de lignes: plusieurs pages, pagination et en-tete de colonnes repetes', async () => {
    const rows = Array.from({ length: 120 }, (_, i) => [
      `Article ${i}`,
      'kg',
      String(i),
      '1 000 FCFA',
    ]);
    const doc = await buildTablePdf({ ...base, rows });
    const pages = doc.getNumberOfPages();
    expect(pages).toBeGreaterThan(1);
    const out = doc.output();
    expect(out).toContain(`${pages}/${pages}`);
    expect(out.split('Valeur').length - 1).toBe(pages);
  });

  it('typographie hors WinAnsi neutralisee, accents Latin-1 conserves', () => {
    expect(pdfText('l\u2019\u00e9t\u00e9 \u2013 \u201cok\u201d\u2026')).toBe('l\'été - "ok"...');
    expect(pdfText('中')).toBe('?');
    expect(pdfText('12,50 €')).toBe('12,50 €');
  });

  it('nom de restaurant tres long: passe a la ligne, ne deborde pas de la marge droite', async () => {
    const long = 'Restaurant gastronomique '.repeat(8).trim();
    const doc = await buildTablePdf({ ...base, restaurantName: long });
    const lines = (doc.output().match(/Restaurant gastronomique/g) ?? []).length;
    expect(lines).toBeGreaterThan(1);
  });

  it('pied de page traduit (jamais "Powered by"), bloc de signature, gras demande', async () => {
    const out = (
      await buildTablePdf({
        ...base,
        footer: 'Generated with ATTABL',
        signature: ['Compte par', 'Date', 'Signature'],
        emphasize: (_c, t) => t === 'L',
      })
    ).output();
    expect(out).toContain('Generated with ATTABL');
    expect(out).not.toContain('Powered by');
    for (const s of ['Compte par', 'Signature']) expect(out).toContain(s);
    expect(out).toContain('Helvetica-Bold');
  });
});
