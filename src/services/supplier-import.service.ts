import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { ServiceError } from './errors';
import { logger } from '@/lib/logger';
import { phoneSchema } from '@/lib/validations/common.schema';
import {
  findHeaderRow,
  mapHeaders,
  parseBooleanCell,
  readFirstSheetRows,
  isEmptyRow,
  type ImportRowError,
} from '@/lib/excel-parse';
import type { ParsedSupplierRow, SupplierImportResult } from '@/types/supplier.types';
import { WORKBOOK_REJECTED, WORKBOOK_REJECTED_MESSAGE } from '@/lib/excel-taille';

// --- Column aliases (tolerant FR / EN, accents/spacing stripped) --

const SUPPLIER_ALIASES: Record<string, string[]> = {
  name: [
    'name',
    'nom',
    'supplier',
    'suppliername',
    'fournisseur',
    'nomfournisseur',
    'raisonsociale',
  ],
  contact_name: [
    'contact',
    'contactname',
    'contactperson',
    'personnecontact',
    'nomcontact',
    'responsable',
  ],
  phone: ['phone', 'telephone', 'tel', 'mobile', 'numero', 'numerotelephone', 'contactphone'],
  email: ['email', 'e-mail', 'courriel', 'mail', 'adresseemail', 'contactemail'],
  address: ['address', 'adresse', 'addresse', 'lieu'],
  notes: ['notes', 'note', 'remarque', 'remarques', 'commentaire', 'commentaires'],
  is_active: ['active', 'actif', 'isactive', 'estactif', 'statut', 'status', 'enabled'],
};

// --- Row validation schema --------------------------------

const ACTIVE_WORDS = ['actif', 'active'];
const INACTIVE_WORDS = ['inactif', 'inactive'];

/**
 * Statut d'un fournisseur: actif / inactif / active / inactive, ou les valeurs
 * oui/non de `parseBooleanCell`. `undefined` = valeur non reconnue (B100).
 */
function parseSupplierActive(value: unknown): boolean | undefined {
  const word = String(value).trim().toLowerCase();
  if (ACTIVE_WORDS.includes(word)) return true;
  if (INACTIVE_WORDS.includes(word)) return false;
  // Deux defauts opposes: une valeur reconnue rend la meme reponse aux deux.
  const asTrue = parseBooleanCell(value, true);
  const asFalse = parseBooleanCell(value, false);
  return asTrue === asFalse ? asTrue : undefined;
}

// Audit B101: memes bornes que `actionUpdateSupplier` (actions/suppliers.ts).
// L'import acceptait un nom de 200 caracteres et un telephone libre de 50: la
// fiche importee ne pouvait ensuite plus etre modifiee (message generique).
const supplierRowSchema = z.object({
  name: z
    .string({ error: 'Le nom du fournisseur est requis' })
    .min(1, 'Le nom du fournisseur est requis')
    .max(100, 'Le nom doit faire 100 caractères ou moins'),
  contact_name: z.string().max(100, 'Le contact doit faire 100 caractères ou moins').nullable(),
  phone: phoneSchema.nullable(),
  // email is optional; when provided it must be a valid address (else row error).
  email: z.string().email('Email invalide').max(255).nullable(),
  address: z.string().max(300, 'L adresse doit faire 300 caractères ou moins').nullable(),
  notes: z.string().max(1000).nullable(),
  is_active: z.boolean().nullable(),
});

function cellToTrimmedStringOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  return s === '' ? null : s;
}

// --- Service ----------------------------------------------

export interface SupplierImportService {
  parseExcel(buffer: ArrayBuffer): Promise<{ rows: ParsedSupplierRow[]; errors: ImportRowError[] }>;
  importFromExcel(tenantId: string, buffer: ArrayBuffer): Promise<SupplierImportResult>;
  generateTemplate(): Promise<Buffer>;
}

/**
 * Supplier Excel import service.
 *
 * MERGE (upsert) by lower(name) per tenant: existing suppliers are UPDATED with
 * the provided fields, unknown names are INSERTED. Never deletes. Follows the DI
 * pattern (receives a SupabaseClient) so it can be unit-tested with a mock.
 */
export function createSupplierImportService(supabase: SupabaseClient): SupplierImportService {
  return {
    async parseExcel(
      buffer: ArrayBuffer,
    ): Promise<{ rows: ParsedSupplierRow[]; errors: ImportRowError[] }> {
      let rawData: unknown[][];
      try {
        rawData = await readFirstSheetRows(buffer);
      } catch (error) {
        if (error instanceof Error && error.message === WORKBOOK_REJECTED) {
          throw new ServiceError(WORKBOOK_REJECTED_MESSAGE, 'VALIDATION');
        }
        throw new ServiceError('Le fichier Excel ne contient aucune feuille', 'VALIDATION');
      }

      if (rawData.length < 2) {
        throw new ServiceError(
          "Le fichier Excel doit contenir une ligne d'en-tête et au moins une ligne de données",
          'VALIDATION',
        );
      }

      // Le modele ATTABL place un titre au-dessus des en-tetes (findHeaderRow).
      const headerIndex = findHeaderRow(SUPPLIER_ALIASES, rawData, ['name']);
      if (headerIndex === -1) {
        throw new ServiceError(
          'Colonne obligatoire manquante : Nom (Name). Colonnes attendues : Nom, Contact, Téléphone, Email, Adresse, Notes, Actif',
          'VALIDATION',
        );
      }

      const headerRow = (rawData[headerIndex] ?? []).map((c) => (c == null ? '' : String(c)));
      const headerMapping = mapHeaders(SUPPLIER_ALIASES, headerRow);
      const mappedFields = new Set(headerMapping.values());
      const rows: ParsedSupplierRow[] = [];
      const errors: ImportRowError[] = [];

      for (let i = headerIndex + 1; i < rawData.length; i++) {
        const cells = rawData[i] as unknown[];
        if (isEmptyRow(cells)) continue;

        const rowNumber = i + 1; // 1-based, matches what the user sees in Excel.

        const rawRow: Record<string, unknown> = {};
        for (const [colIndex, fieldName] of headerMapping.entries()) {
          rawRow[fieldName] = cells[colIndex] ?? null;
        }

        // B100: un statut non reconnu ("en pause") est une erreur de ligne. Avant,
        // la valeur par defaut `true` s'appliquait: "Inactif" creait ou remettait
        // le fournisseur actif, sans un mot.
        const rawActive =
          mappedFields.has('is_active') &&
          rawRow.is_active != null &&
          String(rawRow.is_active).trim() !== ''
            ? rawRow.is_active
            : null;
        const isActive = rawActive === null ? null : parseSupplierActive(rawActive);
        if (isActive === undefined) {
          errors.push({
            row: rowNumber,
            message: `Statut non reconnu : ${String(rawActive).trim()} (attendu : actif ou inactif)`,
          });
          continue;
        }

        const rowToValidate = {
          name: rawRow.name != null ? String(rawRow.name).trim() : '',
          contact_name: cellToTrimmedStringOrNull(rawRow.contact_name),
          phone: cellToTrimmedStringOrNull(rawRow.phone),
          email: cellToTrimmedStringOrNull(rawRow.email),
          address: cellToTrimmedStringOrNull(rawRow.address),
          notes: cellToTrimmedStringOrNull(rawRow.notes),
          is_active: isActive,
        };

        const result = supplierRowSchema.safeParse(rowToValidate);
        if (!result.success) {
          const messages = result.error.issues.map((issue) => issue.message).join('; ');
          errors.push({ row: rowNumber, message: messages });
          continue;
        }

        rows.push({ rowNumber, ...result.data });
      }

      return { rows, errors };
    },

    async importFromExcel(tenantId: string, buffer: ArrayBuffer): Promise<SupplierImportResult> {
      logger.info('Starting Excel supplier import', { tenantId });

      const { rows, errors: parseErrors } = await this.parseExcel(buffer);

      if (rows.length === 0) {
        return {
          suppliersCreated: 0,
          suppliersUpdated: 0,
          suppliersSkipped: parseErrors.length,
          errors: parseErrors,
        };
      }

      // Load existing suppliers ONCE (tenant-scoped) to dedup by lower(name).
      const { data: existing, error: loadError } = await supabase
        .from('suppliers')
        .select('id, name')
        .eq('tenant_id', tenantId);

      if (loadError) {
        throw new ServiceError(
          'Erreur de chargement des fournisseurs existants',
          'INTERNAL',
          loadError,
        );
      }

      const idByLowerName = new Map<string, string>();
      for (const s of (existing as { id: string; name: string }[]) ?? []) {
        idByLowerName.set(s.name.toLowerCase(), s.id);
      }

      const errors: ImportRowError[] = [...parseErrors];
      let created = 0;
      let updated = 0;

      for (const row of rows) {
        const key = row.name.toLowerCase();
        const existingId = idByLowerName.get(key);

        if (existingId) {
          // Update: only the fields actually provided in the sheet.
          const update: Record<string, unknown> = {};
          if (row.contact_name !== null) update.contact_name = row.contact_name;
          if (row.phone !== null) update.phone = row.phone;
          if (row.email !== null) update.email = row.email;
          if (row.address !== null) update.address = row.address;
          if (row.notes !== null) update.notes = row.notes;
          if (row.is_active !== null) update.is_active = row.is_active;

          if (Object.keys(update).length === 0) {
            updated += 1;
            continue;
          }

          const { error } = await supabase
            .from('suppliers')
            .update(update)
            .eq('id', existingId)
            .eq('tenant_id', tenantId);

          if (error) {
            errors.push({ row: row.rowNumber, message: 'Erreur de mise à jour du fournisseur' });
            continue;
          }
          updated += 1;
        } else {
          const { data: inserted, error } = await supabase
            .from('suppliers')
            .insert({
              tenant_id: tenantId,
              name: row.name,
              contact_name: row.contact_name,
              phone: row.phone,
              email: row.email,
              address: row.address,
              notes: row.notes,
              ...(row.is_active !== null ? { is_active: row.is_active } : {}),
            })
            .select('id')
            .single();

          if (error || !inserted) {
            errors.push({ row: row.rowNumber, message: 'Erreur de création du fournisseur' });
            continue;
          }
          // Dedup within the same file: a later row with the same name updates.
          idByLowerName.set(key, (inserted as { id: string }).id);
          created += 1;
        }
      }

      return {
        suppliersCreated: created,
        suppliersUpdated: updated,
        suppliersSkipped: errors.length,
        errors,
      };
    },

    async generateTemplate(): Promise<Buffer> {
      const { buildStyledWorkbook } = await import('@/lib/exports/styled-workbook');
      return buildStyledWorkbook({
        sheetName: 'Suppliers',
        title: 'Import fournisseurs - ATTABL',
        subtitle: 'Une ligne par fournisseur. Ne pas modifier les en-tetes.',
        columns: [
          { header: 'Name', width: 24 },
          { header: 'Contact', width: 20 },
          { header: 'Phone', width: 18 },
          { header: 'Email', width: 26 },
          { header: 'Address', width: 28 },
          { header: 'Notes', width: 24 },
          { header: 'Active', width: 10 },
        ],
        rows: [
          [
            'Boulangerie du Marche',
            'Amadou Diallo',
            '+225 07 00 00 00',
            'contact@boulangerie.ci',
            'Rue du Commerce, Abidjan',
            'Livraison le lundi',
            'Oui',
          ],
          [
            'Grossiste Boissons',
            'Fatou Kone',
            '+221 77 000 00 00',
            'ventes@boissons.sn',
            'Dakar',
            '',
            'Oui',
          ],
        ],
      });
    },
  };
}
