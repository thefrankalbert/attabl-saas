import type { jsPDF, jsPDFOptions } from 'jspdf';

/**
 * Point unique de creation des PDF de QR: sans `compress`, jsPDF embarque les
 * images brutes (4 Mo pour une seule carte). Compression deflate sans perte.
 */
export function createQrPdf(Ctor: typeof jsPDF, options: jsPDFOptions): jsPDF {
  return new Ctor({ ...options, compress: true });
}

/** Ajoute une image PNG compressee (Flate, sans perte) au PDF. */
export function addQrPng(
  pdf: jsPDF,
  imgData: string,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  pdf.addImage(imgData, 'PNG', x, y, w, h, undefined, 'FAST');
}
