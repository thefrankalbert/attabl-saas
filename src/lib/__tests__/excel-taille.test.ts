import { describe, it, expect, vi } from 'vitest';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import {
  assertUnzippedSizeWithin,
  WORKBOOK_REJECTED,
  WORKBOOK_REJECTED_MESSAGE,
} from '@/lib/excel-taille';
import { readFirstSheetRows } from '@/lib/excel-parse';
import { parseRecipeSheet } from '@/services/recipe-import/parser';
import { createSupplierImportService } from '@/services/supplier-import.service';
import type { SupabaseClient } from '@supabase/supabase-js';

const PLAFOND = 200_000;
const CONTENU = 3_000_000;

async function classeur(lignes: number): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Carte');
  sheet.addRow(['Nom', 'Prix']);
  for (let i = 0; i < lignes; i++) sheet.addRow([`Plat ${i}`, 1000 + i]);
  return new Uint8Array(await workbook.xlsx.writeBuffer()).buffer;
}

/** Archive d'une seule entree: `taille` octets nuls, quelques kilo-octets une fois compresses. */
async function archiveGonflee(taille: number = CONTENU): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file('xl/worksheets/sheet1.xml', new Uint8Array(taille));
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

function coller(...morceaux: Uint8Array[]): ArrayBuffer {
  const tout = new Uint8Array(morceaux.reduce((somme, m) => somme + m.length, 0));
  let position = 0;
  for (const morceau of morceaux) {
    tout.set(morceau, position);
    position += morceau.length;
  }
  return tout.buffer;
}

describe('assertUnzippedSizeWithin', () => {
  it('laisse passer un classeur ordinaire, et la lecture rend ses lignes', async () => {
    const buffer = await classeur(50);
    await expect(assertUnzippedSizeWithin(buffer)).resolves.toBeUndefined();
    expect(await readFirstSheetRows(buffer)).toHaveLength(51);
  });

  it('refuse une archive dont le contenu depasse le plafond', async () => {
    const archive = await archiveGonflee();
    expect(archive.length).toBeLessThan(PLAFOND);
    await expect(assertUnzippedSizeWithin(coller(archive), PLAFOND)).rejects.toThrow(
      WORKBOOK_REJECTED,
    );
    // Temoin: la meme archive passe quand le plafond couvre son contenu.
    await expect(assertUnzippedSizeWithin(coller(archive), CONTENU)).resolves.toBeUndefined();
  });

  it('la refuse aussi avec des octets ajoutes apres la fin de l archive', async () => {
    const buffer = coller(await archiveGonflee(), new Uint8Array(70_000));
    await expect(assertUnzippedSizeWithin(buffer, PLAFOND)).rejects.toThrow(WORKBOOK_REJECTED);
  });

  it('la refuse aussi quand la fin de l archive annonce zero entree', async () => {
    const archive = await archiveGonflee();
    const vue = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
    const fin = archive.length - 22;
    expect(vue.getUint32(fin, true)).toBe(0x06054b50);
    vue.setUint16(fin + 8, 0, true);
    vue.setUint16(fin + 10, 0, true);
    await expect(assertUnzippedSizeWithin(coller(archive), PLAFOND)).rejects.toThrow(
      WORKBOOK_REJECTED,
    );
  });

  it('la refuse aussi derriere une petite archive vide placee devant', async () => {
    const leurre = await new JSZip().generateAsync({ type: 'uint8array' });
    const buffer = coller(leurre, new Uint8Array(1_000), await archiveGonflee());
    await expect(assertUnzippedSizeWithin(buffer, PLAFOND)).rejects.toThrow(WORKBOOK_REJECTED);
  });

  it('ne dit rien pour ce qui n est pas une archive: le lecteur la refuse', async () => {
    const texte = new TextEncoder().encode('bonjour').buffer;
    await expect(assertUnzippedSizeWithin(texte)).resolves.toBeUndefined();
    await expect(readFirstSheetRows(texte)).rejects.toThrow();
  });
});

describe('message des imports quand le classeur est refuse', () => {
  it('fiches techniques et fournisseurs disent la meme phrase claire', async () => {
    // La garde est simulee: le plafond reel est prouve plus haut, sur de petites
    // archives. Ici seul le message de chaque import est en cause.
    vi.doMock('@/lib/excel-taille', async (original) => ({
      ...(await original<typeof import('@/lib/excel-taille')>()),
      assertUnzippedSizeWithin: async () => {
        throw new Error(WORKBOOK_REJECTED);
      },
    }));
    try {
      const fichier = await classeur(3);
      await expect(parseRecipeSheet(fichier)).rejects.toThrow(WORKBOOK_REJECTED_MESSAGE);
      const service = createSupplierImportService({} as SupabaseClient);
      await expect(service.parseExcel(fichier)).rejects.toThrow(WORKBOOK_REJECTED_MESSAGE);
    } finally {
      vi.doUnmock('@/lib/excel-taille');
    }
  });

  it('un classeur vide garde son message a lui', async () => {
    vi.resetModules();
    const vide = new Uint8Array(await new ExcelJS.Workbook().xlsx.writeBuffer()).buffer;
    await expect(parseRecipeSheet(vide)).rejects.toThrow('aucune feuille');
  });
});
