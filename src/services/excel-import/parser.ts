import { ServiceError } from '../errors';
import { findHeaderRow, mapHeaders, readFirstSheetRows } from '@/lib/excel-parse';
import { WORKBOOK_REJECTED, WORKBOOK_REJECTED_MESSAGE } from '@/lib/excel-taille';
import { COLUMN_ALIASES } from './columns';
import { excelRowSchema } from './row-schema';
import { parseBooleanCell } from './cells';
import { MENU_PRICE_REJECTION_LABEL, readMenuPrice } from '@/lib/utils/parse-price-text';
import type { ParsedRow, ImportRowError } from './types';

// --- Excel Parsing --------------------------------------------

/**
 * Parses an Excel ArrayBuffer into validated rows.
 * Collects errors per row instead of throwing on the first invalid row.
 */
export async function parseExcelBuffer(
  buffer: ArrayBuffer,
  currency?: string | null,
): Promise<{ rows: ParsedRow[]; errors: ImportRowError[] }> {
  // Lecture partagee avec l'import de fiches techniques: une seule
  // implementation, donc un seul endroit ou la lecture de fichiers uploades peut
  // se tromper. Voir readFirstSheetRows pour le retrait de SheetJS.
  let rawData: unknown[][];
  try {
    rawData = await readFirstSheetRows(buffer);
  } catch (error) {
    if (error instanceof Error && error.message === 'EMPTY_WORKBOOK') {
      throw new ServiceError('Le fichier Excel ne contient aucune feuille', 'VALIDATION');
    }
    if (error instanceof Error && error.message === WORKBOOK_REJECTED) {
      throw new ServiceError(WORKBOOK_REJECTED_MESSAGE, 'VALIDATION');
    }
    throw error;
  }

  // Le modele ATTABL place un titre au-dessus des en-tetes: on cherche la ligne
  // qui porte les colonnes obligatoires au lieu de supposer la ligne 1.
  const headerIndex = findHeaderRow(COLUMN_ALIASES, rawData, ['category', 'name', 'price']);
  if (headerIndex === -1) {
    throw new ServiceError(
      "Colonnes obligatoires introuvables : Catégorie, Nom de l'article, Prix. " +
        "Gardez la ligne d'en-têtes du modèle telle quelle.",
      'VALIDATION',
    );
  }

  const headerMapping = mapHeaders(
    COLUMN_ALIASES,
    (rawData[headerIndex] ?? []).map((c) => String(c ?? '')),
  );
  const rows: ParsedRow[] = [];
  const errors: ImportRowError[] = [];

  for (let i = headerIndex + 1; i < rawData.length; i++) {
    const cells = rawData[i] as unknown[];

    // Skip completely empty rows
    if (
      !cells ||
      cells.length === 0 ||
      cells.every((c) => c === null || c === undefined || c === '')
    ) {
      continue;
    }

    const rowNumber = i + 1; // 1-based for user-facing messages

    // Extract values using the header mapping
    const rawRow: Record<string, unknown> = {};
    for (const [colIndex, fieldName] of headerMapping.entries()) {
      rawRow[fieldName] = cells[colIndex] ?? null;
    }

    // B72 (contre-audit 2): MEME lecture du prix que l'import PDF, par devise.
    // Une cellule numerique reste un nombre (seulement bornee); une cellule
    // texte passe par la regle ("1.50" en FCFA est refuse, "1500 / 2500"
    // aussi). Un prix refuse, nul, negatif ou trop eleve: le plat n'est pas
    // importe, la ligne est signalee.
    const priceReading = readMenuPrice(rawRow.price, currency);
    if (!priceReading.ok) {
      const lu = rawRow.price == null ? '' : String(rawRow.price).trim();
      errors.push({
        row: rowNumber,
        message: `Article non importé : ${MENU_PRICE_REJECTION_LABEL[priceReading.reason]}${lu ? ` ("${lu}")` : ''}. Corrigez le prix dans le fichier.`,
      });
      continue;
    }

    // Coerce types before validation
    const rowToValidate = {
      category: rawRow.category != null ? String(rawRow.category).trim() : '',
      categoryEn: rawRow.categoryEn != null ? String(rawRow.categoryEn).trim() || null : null,
      name: rawRow.name != null ? String(rawRow.name).trim() : '',
      nameEn: rawRow.nameEn != null ? String(rawRow.nameEn).trim() || null : null,
      description: rawRow.description != null ? String(rawRow.description).trim() || null : null,
      descriptionEn:
        rawRow.descriptionEn != null ? String(rawRow.descriptionEn).trim() || null : null,
      price: priceReading.price,
      // Case vide = null: a la creation le plat prend la valeur par defaut, a la
      // mise a jour d'un plat existant on garde sa valeur actuelle.
      isAvailable: isBlankCell(rawRow.available) ? null : parseBooleanCell(rawRow.available, true),
      isFeatured: isBlankCell(rawRow.featured) ? null : parseBooleanCell(rawRow.featured, false),
      menu: rawRow.menu != null ? String(rawRow.menu).trim() || null : null,
    };

    const result = excelRowSchema.safeParse(rowToValidate);

    if (!result.success) {
      const messages = result.error.issues.map((issue) => issue.message).join('; ');
      errors.push({ row: rowNumber, message: messages });
      continue;
    }

    rows.push({
      rowNumber,
      category: result.data.category,
      categoryEn: result.data.categoryEn ?? null,
      name: result.data.name,
      nameEn: result.data.nameEn ?? null,
      description: result.data.description ?? null,
      descriptionEn: result.data.descriptionEn ?? null,
      price: result.data.price,
      isAvailable: result.data.isAvailable,
      isFeatured: result.data.isFeatured,
      menu: result.data.menu,
    });
  }

  return { rows, errors };
}

function isBlankCell(value: unknown): boolean {
  return value === null || value === undefined || String(value).trim() === '';
}
