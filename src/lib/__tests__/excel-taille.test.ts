import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { assertUnzippedSizeWithin, WORKBOOK_REJECTED } from '@/lib/excel-taille';
import { readFirstSheetRows } from '@/lib/excel-parse';

async function classeur(lignes: number): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Carte');
  sheet.addRow(['Nom', 'Prix']);
  for (let i = 0; i < lignes; i++) sheet.addRow([`Plat ${i}`, 1000 + i]);
  const data = await workbook.xlsx.writeBuffer();
  return new Uint8Array(data).buffer;
}

describe('assertUnzippedSizeWithin', () => {
  it('laisse passer un classeur ordinaire, et la lecture rend ses lignes', async () => {
    const buffer = await classeur(50);
    expect(() => assertUnzippedSizeWithin(buffer)).not.toThrow();
    expect(await readFirstSheetRows(buffer)).toHaveLength(51);
  });

  it('refuse le meme classeur quand son contenu decompresse depasse le plafond', async () => {
    const buffer = await classeur(50);
    expect(buffer.byteLength).toBeLessThan(20_000);
    expect(() => assertUnzippedSizeWithin(buffer, 20_000)).toThrow(WORKBOOK_REJECTED);
  });

  it('refuse une archive tronquee au lieu de la passer au lecteur', async () => {
    const entier = new Uint8Array(await classeur(5));
    // Le repertoire central reste en fin de fichier, mais les donnees qu'il
    // designe sont coupees: les adresses ne tombent plus sur une entree.
    const coupe = new Uint8Array([...entier.subarray(0, 40), ...entier.subarray(400)]);
    expect(() => assertUnzippedSizeWithin(coupe.buffer)).toThrow(WORKBOOK_REJECTED);
  });

  it('ne dit rien pour ce qui n est pas une archive', () => {
    expect(() =>
      assertUnzippedSizeWithin(new TextEncoder().encode('bonjour').buffer),
    ).not.toThrow();
  });
});
