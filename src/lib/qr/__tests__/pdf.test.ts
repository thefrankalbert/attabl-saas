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

  // Tout le code QR (lib/qr et components/qr, hors tests) passe par createQrPdf:
  // ni `new jsPDF(`, ni alias/renommage de l'import (`jsPDF as X`, `const X = jsPDF`,
  // `.default`) hors du helper. Les usages jsPDF hors QR (rapports, recus) restent permis.
  it('aucun fichier QR ne cree un jsPDF sans passer par createQrPdf', () => {
    const root = path.resolve(__dirname, '../../..');
    const walk = (d: string): string[] =>
      fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
        // nosemgrep: path-join-resolve-traversal -- test-only, names come from readdirSync of src/
        const p = path.join(d, e.name);
        if (e.isDirectory()) return e.name === '__tests__' ? [] : walk(p);
        return /\.(ts|tsx)$/.test(e.name) ? [p] : [];
      });
    const files = [
      ...walk(path.join(root, 'lib/qr')),
      ...walk(path.join(root, 'components/qr')),
    ].filter((f) => !f.endsWith(path.join('lib', 'qr', 'pdf.ts')));
    expect(files.length).toBeGreaterThan(10);
    const usesJsPdf = files.filter((f) => /jspdf/i.test(fs.readFileSync(f, 'utf8')));
    expect(usesJsPdf.length).toBeGreaterThanOrEqual(4);
    for (const f of usesJsPdf) {
      const src = fs.readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/new\s+\w*jsPDF\w*\s*\(/i);
      expect(src, f).not.toMatch(/jsPDF\s+as\s+\w+/);
      expect(src, f).not.toMatch(/=\s*jsPDF\s*;/);
      expect(src, f).not.toMatch(/new\s+\(?\s*\w*\.default/);
      expect(src, f).toContain('createQrPdf');
    }
  });
});
