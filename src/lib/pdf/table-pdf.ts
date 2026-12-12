import type { jsPDF as JsPDF } from 'jspdf';
import { pdfSafe } from '@/lib/receipt/receipt-pdf';

/**
 * Document A4 "en-tete + tableau" des exports PDF (stock, commandes, facturation).
 * Meme mise en page que le rapport d'activite (useReportExports): palette
 * neutre, titre, restaurant, lignes de contexte, tableau autoTable qui coupe
 * proprement les pages, pied "Powered by ATTABL" et pagination sur chaque page.
 */

/** Format d'un export: PDF (principal) ou CSV. */
export type ExportFormat = 'pdf' | 'csv';

interface PdfColumn {
  label: string;
  align?: 'left' | 'right';
}

export interface TablePdfInput {
  title: string;
  restaurantName: string;
  /** Lignes de contexte sous le restaurant (periode, date de generation...). */
  meta?: string[];
  columns: PdfColumn[];
  rows: string[][];
  /** Ligne de totaux alignee sur les colonnes (cellule vide ou texte). */
  totals?: string[];
  /** Impose le sens de la page; sinon paysage des que le tableau a plus de 6 colonnes. */
  orientation?: 'portrait' | 'landscape';
}

/** Palette et marge des documents PDF: une seule source (Rapports compris). */
export const PDF_INK: [number, number, number] = [24, 24, 27];
export const PDF_MUTED: [number, number, number] = [113, 113, 122];
export const PDF_FAINT: [number, number, number] = [161, 161, 170];
export const PDF_LINE: [number, number, number] = [228, 228, 231];
export const PDF_MARGIN = 16;
const INK = PDF_INK;
const MUTED = PDF_MUTED;
const FAINT = PDF_FAINT;
const LINE = PDF_LINE;
const M = PDF_MARGIN;
const MAX_PORTRAIT_COLUMNS = 6;

/**
 * Les polices integrees de jsPDF sont en WinAnsi: les espaces fines des
 * milliers (pdfSafe), la typographie riche et tout ce qui sort du Latin-1
 * (hors oe et euro, que WinAnsi porte) deviendraient des glyphes manquants.
 */
export function pdfText(text: string): string {
  return pdfSafe(text)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[^\u0000-\u00ff\u0152\u0153\u20ac]/g, '?');
}

/**
 * Pied de page de chaque page: "Powered by ATTABL" et "p/N". A appeler APRES
 * les tableaux (le nombre de pages n'est connu qu'alors).
 */
export function drawPdfFooter(doc: JsPDF, right: number): void {
  const pageCount = doc.getNumberOfPages();
  const pageH = doc.internal.pageSize.getHeight();
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...PDF_FAINT);
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.text('Powered by ATTABL', PDF_MARGIN, pageH - 8);
    doc.text(`${p}/${pageCount}`, right, pageH - 8, { align: 'right' });
  }
}

// autoTable n'applique pas l'alignement d'une colonne a son en-tete ni a son pied.
const cell = (content: string, halign: 'left' | 'right' = 'left') => ({
  content,
  styles: { halign },
});

export async function buildTablePdf(input: TablePdfInput): Promise<JsPDF> {
  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;
  const { columns, rows, totals } = input;
  const orientation =
    input.orientation ?? (columns.length > MAX_PORTRAIT_COLUMNS ? 'landscape' : 'portrait');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation });
  const pageW = doc.internal.pageSize.getWidth();
  const right = pageW - M;

  // --- En-tete ---
  let y = 22;
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...INK);
  const wrap = (text: string) => doc.splitTextToSize(pdfText(text), right - M) as string[];
  doc.setFontSize(20);
  for (const part of wrap(input.title)) {
    doc.text(part, M, y);
    y += 8;
  }
  y -= 1;
  doc.setFontSize(11);
  for (const part of wrap(input.restaurantName)) {
    doc.text(part, M, y);
    y += 5;
  }
  y += 0.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(...MUTED);
  for (const line of input.meta ?? []) {
    for (const part of wrap(line)) {
      doc.text(part, M, y);
      y += 5;
    }
  }
  y += 1;
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.3);
  doc.line(M, y, right, y);
  y += 8;

  // --- Tableau ---
  // Colonne de chiffres: largeur du contenu, jamais coupee. Colonne a remplir
  // a la main (fiche de comptage, toute vide): largeur et hauteur de saisie.
  const blank = columns.map((_, i) => rows.length > 0 && rows.every((r) => !r[i]));
  const columnStyles = Object.fromEntries(
    columns.map((c, i) => [
      i,
      {
        halign: c.align ?? 'left',
        cellWidth: blank[i] ? 32 : c.align === 'right' ? ('wrap' as const) : ('auto' as const),
      },
    ]),
  );
  autoTable(doc, {
    startY: y,
    theme: 'plain',
    margin: { left: M, right: M, bottom: 16 },
    head: [columns.map((c) => cell(pdfText(c.label), c.align))],
    body: rows.map((r) => r.map(pdfText)),
    foot: totals ? [totals.map((v, i) => cell(pdfText(v), columns[i]?.align))] : undefined,
    showFoot: 'lastPage',
    styles: {
      font: 'helvetica',
      fontSize: 9,
      textColor: INK,
      cellPadding: { top: blank.some(Boolean) ? 4 : 2, right: 1.5, bottom: 2, left: 1.5 },
      overflow: 'linebreak',
      lineColor: [245, 245, 245],
      lineWidth: { bottom: 0.1 },
    },
    headStyles: {
      fontStyle: 'bold',
      fontSize: 7.5,
      textColor: FAINT,
      fillColor: [255, 255, 255],
      cellPadding: { top: 0, right: 1.5, bottom: 2, left: 1.5 },
      lineColor: LINE,
      lineWidth: { bottom: 0.3 },
    },
    footStyles: {
      fontStyle: 'bold',
      fillColor: [255, 255, 255],
      textColor: INK,
      lineColor: LINE,
      lineWidth: { top: 0.3 },
    },
    columnStyles,
  });

  drawPdfFooter(doc, right);
  return doc;
}
