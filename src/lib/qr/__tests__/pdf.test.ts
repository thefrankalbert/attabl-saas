import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import { createQrPdf, addQrPng } from '../pdf';
import type { jsPDF } from 'jspdf';

describe('pdf QR compresse', () => {
  it('createQrPdf impose compress: true et garde les autres options', () => {
    const Ctor = vi.fn();
    createQrPdf(Ctor as unknown as typeof jsPDF, { unit: 'mm', format: 'a4' });
    expect(Ctor).toHaveBeenCalledWith({ unit: 'mm', format: 'a4', compress: true });
  });

  it('addQrPng demande la compression FAST', () => {
    const addImage = vi.fn();
    addQrPng({ addImage } as unknown as jsPDF, 'data', 1, 2, 3, 4);
    expect(addImage).toHaveBeenCalledWith('data', 'PNG', 1, 2, 3, 4, undefined, 'FAST');
  });

  // Les 4 chemins d'export (carte, planche A4, lot, onboarding) passent par le meme helper:
  // aucun `new jsPDF(` direct ne doit revenir dans le code QR.
  it('aucun chemin QR ne cree un jsPDF sans passer par createQrPdf', () => {
    const root = path.resolve(__dirname, '../../..');
    const files = [
      'components/qr/QRExportBar.tsx',
      'components/qr/QRExportPanel.tsx',
      'components/qr/LaunchQR.tsx',
      'lib/qr/export-card.ts',
    ];
    for (const f of files) {
      const src = fs.readFileSync(path.join(root, f), 'utf8');
      expect(src, f).not.toMatch(/new jsPDF\(/);
      expect(src, f).toContain('createQrPdf');
    }
  });
});
