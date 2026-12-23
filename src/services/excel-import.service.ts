import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from './errors';
import { logger } from '@/lib/logger';
import {
  bulkImportMenuRows,
  type MenuBulkImportOptions,
  type MenuBulkImportRow,
} from '@/lib/menu-bulk-import';
import { parseExcelBuffer } from './excel-import/parser';
import { generateExcelTemplate } from './excel-import/template';
import type { ImportResult, ImportRowError, ParsedRow } from './excel-import/types';

// --- Service --------------------------------------------------

export interface ExcelImportService {
  parseExcel(
    buffer: ArrayBuffer,
    currency?: string | null,
  ): Promise<{ rows: ParsedRow[]; errors: ImportRowError[] }>;
  groupByCategory(
    rows: ParsedRow[],
  ): Map<string, { categoryEn: string | null; items: ParsedRow[] }>;
  importToDatabase(
    tenantId: string,
    menuId: string,
    rows: ParsedRow[],
    options?: MenuBulkImportOptions,
  ): Promise<ImportResult>;
  importFromExcel(
    tenantId: string,
    menuId: string,
    buffer: ArrayBuffer,
    options?: MenuBulkImportOptions,
    /** Devise du restaurant: regle de lecture des prix en texte (B72). */
    currency?: string | null,
  ): Promise<ImportResult>;
  /** Repartit les lignes par carte (colonne "Carte"), cartes du restaurant seulement. */
  splitByMenu(
    tenantId: string,
    defaultMenuId: string,
    rows: ParsedRow[],
  ): Promise<{ groups: Map<string, ParsedRow[]>; errors: ImportRowError[] }>;
  generateTemplate(): Promise<Buffer>;
}

/**
 * Excel import service for menu data.
 *
 * Parses an Excel file with menu items grouped by category,
 * validates each row, and imports them into the database.
 *
 * Follows the project DI pattern: receives a SupabaseClient.
 */
export function createExcelImportService(supabase: SupabaseClient): ExcelImportService {
  return {
    /**
     * Parses an Excel ArrayBuffer into validated rows.
     * Collects errors per row instead of throwing on the first invalid row.
     */
    async parseExcel(
      buffer: ArrayBuffer,
      currency?: string | null,
    ): Promise<{ rows: ParsedRow[]; errors: ImportRowError[] }> {
      return parseExcelBuffer(buffer, currency);
    },

    /**
     * Groups parsed rows by category name.
     * Returns a Map where keys are category names and values are item arrays.
     */
    groupByCategory(
      rows: ParsedRow[],
    ): Map<string, { categoryEn: string | null; items: ParsedRow[] }> {
      const groups = new Map<string, { categoryEn: string | null; items: ParsedRow[] }>();

      for (const row of rows) {
        const existing = groups.get(row.category);
        if (existing) {
          existing.items.push(row);
          // Use the first non-null English name encountered
          if (!existing.categoryEn && row.categoryEn) {
            existing.categoryEn = row.categoryEn;
          }
        } else {
          groups.set(row.category, {
            categoryEn: row.categoryEn,
            items: [row],
          });
        }
      }

      return groups;
    },

    /**
     * Imports parsed and validated rows into Supabase.
     *
     * For each category:
     * 1. Checks if the category already exists (by name + tenant_id)
     * 2. Creates it if not
     * 3. Creates new items, updates the ones already present (same category + name)
     *
     * Returns a summary of the import operation.
     */
    async importToDatabase(
      tenantId: string,
      menuId: string,
      rows: ParsedRow[],
      options: MenuBulkImportOptions = {},
    ): Promise<ImportResult> {
      const grouped = this.groupByCategory(rows);
      const bulkGrouped = new Map<
        string,
        { categoryEn: string | null; items: MenuBulkImportRow[] }
      >();

      for (const [categoryName, group] of grouped) {
        bulkGrouped.set(categoryName, {
          categoryEn: group.categoryEn,
          items: group.items.map((item) => ({
            rowKey: item.rowNumber,
            category: item.category,
            categoryEn: item.categoryEn,
            name: item.name,
            nameEn: item.nameEn,
            description: item.description,
            descriptionEn: item.descriptionEn,
            price: item.price,
            isAvailable: item.isAvailable,
            isFeatured: item.isFeatured,
          })),
        });
      }

      const bulk = await bulkImportMenuRows(supabase, tenantId, menuId, bulkGrouped, options);

      return {
        categoriesCreated: bulk.categoriesCreated,
        categoriesExisting: bulk.categoriesExisting,
        itemsCreated: bulk.itemsCreated,
        itemsUpdated: bulk.itemsUpdated,
        itemsSkipped: bulk.itemsSkipped,
        errors: bulk.errors.map((e) => ({ row: e.key, message: e.message })),
      };
    },

    async splitByMenu(
      tenantId: string,
      defaultMenuId: string,
      rows: ParsedRow[],
    ): Promise<{ groups: Map<string, ParsedRow[]>; errors: ImportRowError[] }> {
      const groups = new Map<string, ParsedRow[]>();
      const errors: ImportRowError[] = [];
      const add = (id: string, row: ParsedRow) => groups.set(id, [...(groups.get(id) ?? []), row]);

      const cle = (nom: string) => nom.trim().toLocaleLowerCase('fr');
      // Plusieurs cartes peuvent porter le meme nom (aucune contrainte) : on garde toutes les correspondances.
      const menuIdsByName = new Map<string, string[]>();
      if (rows.some((r) => r.menu)) {
        const { data, error } = await supabase
          .from('menus')
          .select('id, name')
          .eq('tenant_id', tenantId);
        if (error) {
          logger.error('Excel import: menus lookup failed', error, { tenantId });
          throw new ServiceError('Impossible de lire vos cartes', 'INTERNAL');
        }
        for (const m of (data ?? []) as { id: string; name: string }[]) {
          menuIdsByName.set(cle(m.name), [...(menuIdsByName.get(cle(m.name)) ?? []), m.id]);
        }
      }

      for (const row of rows) {
        if (!row.menu) {
          add(defaultMenuId, row);
          continue;
        }
        const ids = menuIdsByName.get(cle(row.menu)) ?? [];
        if (ids.length === 1) add(ids[0], row);
        else
          errors.push({
            row: row.rowNumber,
            message:
              ids.length === 0
                ? `Article non importé : la carte "${row.menu}" n'existe pas. Créez-la dans ATTABL ou corrigez son nom.`
                : `Article non importé : plusieurs cartes s'appellent "${row.menu}". Renommez-en une dans ATTABL.`,
          });
      }
      return { groups, errors };
    },

    /**
     * Full import pipeline: parse + validate + insert.
     *
     * @param tenantId - The tenant performing the import
     * @param menuId - The menu to import items into
     * @param buffer - The Excel file as an ArrayBuffer
     * @returns ImportResult with counts and row-level errors
     */
    async importFromExcel(
      tenantId: string,
      menuId: string,
      buffer: ArrayBuffer,
      options: MenuBulkImportOptions = {},
      currency?: string | null,
    ): Promise<ImportResult> {
      logger.info('Starting Excel menu import', { tenantId, menuId });

      const { rows, errors: parseErrors } = await this.parseExcel(buffer, currency);

      if (rows.length === 0 && parseErrors.length > 0) {
        return {
          categoriesCreated: 0,
          categoriesExisting: 0,
          itemsCreated: 0,
          itemsUpdated: 0,
          itemsSkipped: parseErrors.length,
          errors: parseErrors,
        };
      }

      if (rows.length === 0) {
        throw new ServiceError(
          "Aucun article trouvé sous la ligne d'en-têtes du fichier",
          'VALIDATION',
        );
      }

      // Defaut 19 : colonne "Carte" facultative. Les lignes vont dans la carte
      // nommee (cartes de CE restaurant seulement), sinon dans la carte choisie.
      const { groups, errors: menuErrors } = await this.splitByMenu(tenantId, menuId, rows);

      const result: ImportResult = {
        categoriesCreated: 0,
        categoriesExisting: 0,
        itemsCreated: 0,
        itemsUpdated: 0,
        itemsSkipped: 0,
        errors: [],
      };
      let restant = options.maxNewItems;
      for (const [targetMenuId, menuRows] of groups) {
        const part = await this.importToDatabase(tenantId, targetMenuId, menuRows, {
          ...options,
          maxNewItems: restant,
        });
        // La limite du forfait vaut pour tout le fichier, pas pour chaque carte.
        if (restant !== undefined) restant = Math.max(0, restant - part.itemsCreated);
        result.categoriesCreated += part.categoriesCreated;
        result.categoriesExisting += part.categoriesExisting;
        result.itemsCreated += part.itemsCreated;
        result.itemsUpdated += part.itemsUpdated;
        result.itemsSkipped += part.itemsSkipped;
        result.errors.push(...part.errors);
      }

      // Merge parse errors into the final result
      result.errors = [...parseErrors, ...menuErrors, ...result.errors];
      result.itemsSkipped += parseErrors.length + menuErrors.length;

      return result;
    },

    /**
     * Generates a blank Excel template with correct headers and example rows.
     * Returns the file as a Buffer ready for download.
     */
    async generateTemplate(): Promise<Buffer> {
      return generateExcelTemplate();
    },
  };
}
