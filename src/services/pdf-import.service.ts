import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from './errors';
import { logger } from '@/lib/logger';
import { bulkImportMenuRows, type MenuBulkImportRow } from '@/lib/menu-bulk-import';
import { readMenuPrice, type MenuPriceRejection } from '@/lib/utils/parse-price-text';

// --- Types ----------------------------------------------------

/** Plafond de lignes retenues d'un import par IA. */
const MAX_EXTRACTED_ITEMS = 500;
/** Texte du PDF envoye au modele. Au-dela, la carte est lue en partie (B71). */
const PDF_TEXT_LIMIT = 15_000;

export interface PdfExtractedItem {
  category: string;
  name: string;
  description: string | null;
  price: number;
}

interface PdfExtractionResult {
  items: PdfExtractedItem[];
  pageCount: number;
  textLength: number;
  /**
   * B71: le texte depassait PDF_TEXT_LIMIT, seule la premiere partie de la carte
   * a ete lue. L'apercu le signale; l'import direct est refuse.
   */
  truncated: boolean;
  /**
   * B72 (contre-audit 2): plats NON importes parce que leur prix est refuse
   * (illisible, centimes en FCFA, nul, negatif, trop eleve). Ils ne sont pas
   * dans `items`: un plat a 0 serait en vente gratuitement. L'apercu les
   * nomme; l'import direct refuse.
   */
  notImported: PdfNotImportedItem[];
}

interface PdfNotImportedItem {
  name: string;
  /** Le prix tel que lu dans la reponse du modele. */
  price: string;
  reason: MenuPriceRejection;
}

interface PdfImportResult {
  categoriesCreated: number;
  categoriesExisting: number;
  itemsCreated: number;
  itemsUpdated: number;
  itemsSkipped: number;
  errors: Array<{ index: number; message: string }>;
}

/**
 * Refus qui parlent au restaurateur. Code stable place dans `details.reason`:
 * la route le traduit (errors.menuPdfImport.*), le service reste sans Next.
 */
const PDF_REFUSALS = ['scan', 'unreadable', 'tooLong'] as const;
type PdfRefusal = (typeof PDF_REFUSALS)[number];

/** Le refus PDF porte par une erreur, ou `undefined` pour toute autre erreur. */
export function pdfRefusalOf(error: ServiceError): PdfRefusal | undefined {
  const reason = (error.details as { reason?: unknown } | undefined)?.reason;
  return PDF_REFUSALS.find((refus) => refus === reason);
}

function refusal(reason: PdfRefusal): ServiceError {
  return new ServiceError(`PDF refused: ${reason}`, 'VALIDATION', { reason });
}

// --- Helpers --------------------------------------------------

/**
 * Cleans the AI response to extract valid JSON.
 * Handles markdown code fences and leading/trailing whitespace.
 */
function cleanJsonResponse(raw: string): string {
  let cleaned = raw.trim();

  // Remove markdown code fences (```json ... ``` or ``` ... ```)
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*\n?/, '').replace(/\n?```\s*$/, '');
  }

  return cleaned.trim();
}

// --- Service --------------------------------------------------

export interface PdfImportService {
  extractFromPdf(pdfBuffer: Buffer, currency?: string | null): Promise<PdfExtractionResult>;
  importItems(
    tenantId: string,
    menuId: string,
    items: PdfExtractedItem[],
  ): Promise<PdfImportResult>;
}

/**
 * PDF import service for menu data.
 *
 * Extracts structured menu data from a PDF using Claude AI,
 * then imports into the database following the same pattern
 * as the Excel import service.
 *
 * Follows the project DI pattern: receives a SupabaseClient.
 */
export function createPdfImportService(supabase: SupabaseClient): PdfImportService {
  return {
    /**
     * Extracts structured menu items from a PDF buffer using Claude AI.
     *
     * 1. Parses the PDF text with pdf-parse
     * 2. Sends the text to Claude Haiku for structured extraction
     * 3. Returns an array of extracted items with category, name, description, price
     */
    async extractFromPdf(
      pdfBuffer: Buffer,
      currency?: string | null,
    ): Promise<PdfExtractionResult> {
      const apiKey = process.env.ANTHROPIC_API_KEY;

      if (!apiKey) {
        throw new ServiceError(
          "L'import de carte en PDF n'est pas disponible pour le moment.",
          'INTERNAL',
        );
      }

      // Dynamic import for pdf-parse v2 (class-based API)
      // Le moteur de lecture est charge en premier et donne explicitement: pdf.js
      // le cherche sinon dans un fichier absent de l'application deployee, et
      // TOUT PDF etait refuse. Va avec `serverExternalPackages` (next.config.mjs).
      const { getData } = await import('pdf-parse/worker');
      const { PDFParse } = await import('pdf-parse');
      PDFParse.setWorker(getData());

      let pdfText: string;
      let pageCount: number;
      // Audit B73: `destroy()` dans un `finally`, sinon une lecture en echec
      // laissait le parseur (et son worker) ouvert.
      let parser: InstanceType<typeof PDFParse> | null = null;
      try {
        parser = new PDFParse({ data: new Uint8Array(pdfBuffer) });
        // Sans marque de page: "-- 1 of 1 --" (ajoutee par defaut) faisait passer un
        // scan pour du texte, et la carte partait au modele pour rien.
        const textResult = await parser.getText({ pageJoiner: '' });
        pdfText = textResult.text.trim();
        pageCount = textResult.pages.length;
      } catch (err) {
        logger.error('Failed to parse PDF', err);
        throw refusal('unreadable');
      } finally {
        await parser?.destroy().catch((err: unknown) => {
          logger.warn('Failed to release the PDF parser', { error: String(err) });
        });
      }

      if (!pdfText || pdfText.length < 10) {
        throw refusal('scan');
      }

      logger.info('PDF parsed successfully', {
        pageCount,
        textLength: pdfText.length,
      });

      // Call Claude API for structured extraction
      const { default: Anthropic } = await import('@anthropic-ai/sdk');
      // Le SDK attend 10 minutes par defaut: on borne a 60 s, une seule relance.
      const anthropic = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 1 });

      const prompt = `You are a menu data extraction assistant. Extract all menu items from the following restaurant menu text.

Return a JSON array where each element is an object with these fields:
- "category": the menu category/section name (e.g., "Entrées", "Plats", "Desserts")
- "name": the dish name
- "description": a brief description of the dish (null if not provided)
- "price": the price as a number (no currency symbol, just the numeric value)

Rules:
- Preserve the exact order of items as they appear in the menu
- If a dish has no description, set description to null
- If a price contains a comma as decimal separator (e.g., "12,50"), convert it to a dot (12.50)
- A dot, comma or space followed by exactly three digits is a thousands separator: "1.500" is 1500, "12 500 FCFA" is 12500
- If you cannot determine the price, set it to 0
- Group items under their correct category as shown in the menu
- Do NOT invent or hallucinate items that are not in the text
- Return ONLY the JSON array, no other text

Menu text:
---
${pdfText.substring(0, PDF_TEXT_LIMIT)}
---`;

      let response;
      try {
        response = await anthropic.messages.create({
          model: 'claude-haiku-4-5-20251001',
          max_tokens: 4096,
          messages: [{ role: 'user', content: prompt }],
        });
      } catch (err) {
        logger.error('Claude API call failed', err);
        throw new ServiceError(
          'Failed to extract menu data from PDF. The AI service is unavailable.',
          'INTERNAL',
        );
      }

      // B71: une reponse coupee par la limite de jetons est un JSON tronque.
      // Sans ce controle, l'erreur disait "pas du JSON valide", ce qui ne dit
      // pas quoi faire.
      if (response.stop_reason === 'max_tokens') {
        logger.warn('PDF extraction truncated by max_tokens', { pageCount });
        throw refusal('tooLong');
      }

      // Extract text from response
      const textBlock = response.content.find((block) => block.type === 'text');
      if (!textBlock || textBlock.type !== 'text') {
        throw new ServiceError('Claude returned an empty response', 'INTERNAL');
      }

      const rawJson = cleanJsonResponse(textBlock.text);

      let parsed: unknown;
      try {
        parsed = JSON.parse(rawJson);
      } catch {
        logger.error('Failed to parse Claude JSON response', { rawResponse: textBlock.text });
        throw new ServiceError(
          'Failed to parse the extracted menu data. The AI response was not valid JSON.',
          'INTERNAL',
        );
      }

      if (!Array.isArray(parsed)) {
        throw new ServiceError('Expected a JSON array from the AI extraction', 'INTERNAL');
      }

      // Validate and clean each item
      const items: PdfExtractedItem[] = [];
      const notImported: PdfNotImportedItem[] = [];

      for (const raw of parsed) {
        if (typeof raw !== 'object' || raw === null) continue;

        const item = raw as Record<string, unknown>;
        const category = typeof item.category === 'string' ? item.category.trim() : '';
        const name = typeof item.name === 'string' ? item.name.trim() : '';
        const description =
          typeof item.description === 'string' ? item.description.trim() || null : null;
        // Skip items without a name or category
        if (!name || !category) continue;

        // La sortie du modele n'est pas une entree de confiance: un PDF peut
        // contenir des instructions. Longueurs et prix sont bornes ici, donc
        // sur les deux chemins d'import (apercu puis import, ou import direct).
        // B72: meme lecture du prix que l'import Excel; un prix refuse (y
        // compris nul, negatif ou trop eleve) sort le plat de la liste.
        const reading = readMenuPrice(item.price, currency);
        if (!reading.ok) {
          if (notImported.length < MAX_EXTRACTED_ITEMS) {
            notImported.push({
              name: name.slice(0, 200),
              price: String(item.price ?? '').slice(0, 50),
              reason: reading.reason,
            });
          }
          continue;
        }
        if (items.length >= MAX_EXTRACTED_ITEMS) break;

        items.push({
          category: category.slice(0, 100),
          name: name.slice(0, 200),
          description: description ? description.slice(0, 1000) : null,
          price: reading.price,
        });
      }

      logger.info('PDF extraction completed', {
        itemCount: items.length,
        pageCount,
      });

      return {
        items,
        pageCount,
        textLength: pdfText.length,
        truncated: pdfText.length > PDF_TEXT_LIMIT,
        notImported,
      };
    },

    /**
     * Imports extracted PDF items into the database.
     *
     * Groups items by category, creates categories if needed, creates new
     * menu_items and updates those already present (same category + name).
     */
    async importItems(
      tenantId: string,
      menuId: string,
      items: PdfExtractedItem[],
    ): Promise<PdfImportResult> {
      if (items.length === 0) {
        return {
          categoriesCreated: 0,
          categoriesExisting: 0,
          itemsCreated: 0,
          itemsUpdated: 0,
          itemsSkipped: 0,
          errors: [],
        };
      }

      const grouped = new Map<string, PdfExtractedItem[]>();
      for (const item of items) {
        const existing = grouped.get(item.category);
        if (existing) {
          existing.push(item);
        } else {
          grouped.set(item.category, [item]);
        }
      }

      let globalIndex = 0;
      const bulkGrouped = new Map<
        string,
        { categoryEn: string | null; items: MenuBulkImportRow[] }
      >();

      for (const [categoryName, categoryItems] of grouped) {
        bulkGrouped.set(categoryName, {
          categoryEn: null,
          items: categoryItems.map((item) => {
            const rowKey = globalIndex;
            globalIndex += 1;
            return {
              rowKey,
              category: item.category,
              name: item.name,
              description: item.description,
              price: item.price,
              // null: valeurs par defaut a la creation, inchangees pour un plat deja
              // present (le PDF ne dit rien de la disponibilite).
              isAvailable: null,
              isFeatured: null,
            };
          }),
        });
      }

      const bulk = await bulkImportMenuRows(supabase, tenantId, menuId, bulkGrouped);

      return {
        categoriesCreated: bulk.categoriesCreated,
        categoriesExisting: bulk.categoriesExisting,
        itemsCreated: bulk.itemsCreated,
        itemsUpdated: bulk.itemsUpdated,
        itemsSkipped: bulk.itemsSkipped,
        errors: bulk.errors.map((e) => ({ index: e.key, message: e.message })),
      };
    },
  };
}
