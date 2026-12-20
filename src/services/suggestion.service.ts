import type { SupabaseClient } from '@supabase/supabase-js';
import type { SuggestionType } from '@/types/inventory.types';
import { ServiceError } from './errors';
import { assertOwnedByTenant } from './tenant-ownership';
import { logger } from '@/lib/logger';

interface MenuItem {
  id: string;
  name: string;
  price: number;
  category_id: string | null;
  is_available: boolean;
}

interface CreateSuggestionInput {
  tenant_id: string;
  menu_item_id: string;
  suggested_item_id: string;
  suggestion_type: SuggestionType;
  description?: string | null;
  display_order: number;
}

/**
 * An active `item_suggestions` row (select '*') joined to the source and
 * target menu-item names for display.
 */
interface ActiveSuggestionRow {
  id: string;
  tenant_id: string;
  menu_item_id: string;
  suggested_item_id: string;
  suggestion_type: SuggestionType;
  description: string | null;
  display_order: number;
  is_active: boolean;
  created_at: string;
  menu_item: { name: string } | null;
  suggested_item: { name: string } | null;
}

/**
 * Suggestion service - handles item suggestion CRUD and auto-generation.
 *
 * Used by SuggestionsClient.
 */
export interface SuggestionService {
  createSuggestion(data: CreateSuggestionInput): Promise<void>;
  deactivateSuggestion(suggestionId: string, tenantId: string): Promise<void>;
  bulkDeactivateSuggestions(suggestionIds: string[], tenantId: string): Promise<void>;
  listAvailableItems(tenantId: string): Promise<{ id: string; name: string }[]>;
  listActiveSuggestions(tenantId: string): Promise<ActiveSuggestionRow[]>;
}

export function createSuggestionService(supabase: SupabaseClient): SuggestionService {
  return {
    /**
     * Create a manual suggestion.
     */
    async createSuggestion(data: CreateSuggestionInput): Promise<void> {
      for (const itemId of [data.menu_item_id, data.suggested_item_id]) {
        await assertOwnedByTenant(
          supabase,
          'menu_items',
          itemId,
          data.tenant_id,
          'Plat introuvable pour ce restaurant',
        );
      }
      // Doublon: meme plat source et meme plat suggere, deja actif pour ce tenant.
      // Cette lecture donne un message clair; l'index unique partiel
      // `item_suggestions_active_pair_key` tranche les envois simultanes
      // (double clic), d'ou la traduction du 23505 plus bas (audit B97).
      const { data: existing, error: readError } = await supabase
        .from('item_suggestions')
        .select('id')
        .eq('tenant_id', data.tenant_id)
        .eq('menu_item_id', data.menu_item_id)
        .eq('suggested_item_id', data.suggested_item_id)
        .eq('is_active', true)
        .limit(1);
      if (readError) {
        throw new ServiceError(
          'Erreur lors de la création de la suggestion',
          'INTERNAL',
          readError,
        );
      }
      if (existing && existing.length > 0) {
        throw new ServiceError('Cette suggestion existe déjà.', 'VALIDATION');
      }

      const { error } = await supabase.from('item_suggestions').insert(data);

      if (error) {
        if (error.code === '23505') {
          throw new ServiceError('Cette suggestion existe déjà.', 'CONFLICT', error);
        }
        throw new ServiceError('Erreur lors de la création de la suggestion', 'INTERNAL', error);
      }
    },

    /**
     * Soft-delete a suggestion by setting is_active to false, scoped to tenant.
     */
    async deactivateSuggestion(suggestionId: string, tenantId: string): Promise<void> {
      const { error } = await supabase
        .from('item_suggestions')
        .update({ is_active: false })
        .eq('id', suggestionId)
        .eq('tenant_id', tenantId);

      if (error) {
        throw new ServiceError('Erreur lors de la suppression de la suggestion', 'INTERNAL', error);
      }
    },

    /**
     * Bulk soft-delete suggestions by setting is_active to false, scoped to tenant.
     */
    async bulkDeactivateSuggestions(suggestionIds: string[], tenantId: string): Promise<void> {
      const { error } = await supabase
        .from('item_suggestions')
        .update({ is_active: false })
        .in('id', suggestionIds)
        .eq('tenant_id', tenantId);

      if (error) {
        throw new ServiceError('Erreur lors de la suppression des suggestions', 'INTERNAL', error);
      }
    },

    /**
     * List all available menu items for a tenant (id + name only).
     */
    async listAvailableItems(tenantId: string): Promise<{ id: string; name: string }[]> {
      const { data, error } = await supabase
        .from('menu_items')
        .select('id, name')
        .eq('tenant_id', tenantId)
        .eq('is_available', true)
        .order('name');
      if (error) {
        throw new ServiceError('Erreur lors du chargement des articles', 'INTERNAL', error);
      }
      return (data as { id: string; name: string }[]) || [];
    },

    /**
     * List active suggestions for a tenant with joined source/target
     * menu item names for display.
     */
    async listActiveSuggestions(tenantId: string): Promise<ActiveSuggestionRow[]> {
      const { data, error } = await supabase
        .from('item_suggestions')
        .select(
          '*, menu_item:menu_items!item_suggestions_menu_item_id_fkey(name), suggested_item:menu_items!item_suggestions_suggested_item_id_fkey(name)',
        )
        .eq('tenant_id', tenantId)
        .eq('is_active', true)
        .order('display_order');
      if (error) {
        throw new ServiceError('Erreur lors du chargement des suggestions', 'INTERNAL', error);
      }
      return (data as ActiveSuggestionRow[]) || [];
    },
  };
}

interface GeneratedSuggestion {
  menu_item_id: string;
  suggested_item_id: string;
  suggestion_type: SuggestionType;
  description: string | null;
}

/**
 * Auto-generate suggestions based on menu items:
 * - Pairings: items from different categories at similar price points
 * - Upsells: 20-50% more expensive item in same category
 * - Alternatives: similar price in same category
 */
export function generateSuggestions(items: MenuItem[]): GeneratedSuggestion[] {
  const suggestions: GeneratedSuggestion[] = [];
  const byCategory = new Map<string, MenuItem[]>();

  for (const item of items) {
    if (!item.category_id || !item.is_available) continue;
    const list = byCategory.get(item.category_id) || [];
    list.push(item);
    byCategory.set(item.category_id, list);
  }

  const categories = [...byCategory.keys()];

  for (const item of items) {
    if (!item.category_id || !item.is_available) continue;

    const sameCategory = byCategory.get(item.category_id) || [];

    // Upsells: 20-50% more expensive in same category
    const upsellCandidates = sameCategory.filter(
      (c) => c.id !== item.id && c.price > item.price * 1.2 && c.price <= item.price * 1.5,
    );
    if (upsellCandidates.length > 0) {
      const best = upsellCandidates.sort((a, b) => a.price - b.price)[0];
      suggestions.push({
        menu_item_id: item.id,
        suggested_item_id: best.id,
        suggestion_type: 'upsell',
        description: null,
      });
    }

    // Alternatives: same category, price within 30%
    const altCandidates = sameCategory.filter(
      (c) => c.id !== item.id && Math.abs(c.price - item.price) <= item.price * 0.3,
    );
    if (altCandidates.length > 0) {
      const best = altCandidates[0];
      suggestions.push({
        menu_item_id: item.id,
        suggested_item_id: best.id,
        suggestion_type: 'alternative',
        description: null,
      });
    }

    // Pairings: item from a different category
    const otherCategories = categories.filter((c) => c !== item.category_id);
    if (otherCategories.length > 0) {
      const targetCategory = otherCategories[0];
      const targets = byCategory.get(targetCategory) || [];
      if (targets.length > 0) {
        const closest = targets.toSorted(
          (a, b) => Math.abs(a.price - item.price) - Math.abs(b.price - item.price),
        )[0];
        suggestions.push({
          menu_item_id: item.id,
          suggested_item_id: closest.id,
          suggestion_type: 'pairing',
          description: null,
        });
      }
    }
  }

  // Deduplicate: same source->target pair
  const seen = new Set<string>();
  return suggestions.filter((s) => {
    const key = `${s.menu_item_id}-${s.suggested_item_id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Generate and persist auto-suggestions for a tenant.
 */
export async function generateAndSaveSuggestions(
  supabase: SupabaseClient,
  tenantId: string,
): Promise<number> {
  const { data: items, error: itemsError } = await supabase
    .from('menu_items')
    .select('id, name, price, category_id, is_available')
    .eq('tenant_id', tenantId)
    .eq('is_available', true);

  // Audit B96: une lecture en echec n'est pas "0 suggestion generee". Le
  // restaurateur doit lire une erreur, pas un succes vide.
  if (itemsError || !items) {
    logger.error('Suggestion generation: menu items read failed', {
      tenantId,
      error: itemsError?.message,
    });
    throw new ServiceError('Erreur lors du chargement des articles', 'INTERNAL');
  }

  const generated = generateSuggestions(items as MenuItem[]);
  if (generated.length === 0) return 0;

  // B95: une seule fonction SQL, en transaction: elle n'efface que les
  // suggestions GENEREES (source = 'auto') et garde celles creees a la main.
  // Avant, un DELETE de toutes les suggestions du restaurant puis un INSERT en
  // deux requetes: les suggestions manuelles disparaissaient, et un INSERT en
  // echec laissait le restaurant sans aucune suggestion.
  const rows = generated.map((s, i) => ({
    menu_item_id: s.menu_item_id,
    suggested_item_id: s.suggested_item_id,
    suggestion_type: s.suggestion_type,
    display_order: i,
  }));

  const { data, error } = await supabase.rpc('regenerate_auto_suggestions', {
    p_tenant_id: tenantId,
    p_rows: rows,
  });
  if (error) {
    logger.error('Suggestion generation: regenerate_auto_suggestions failed', {
      tenantId,
      error: error.message,
    });
    throw new ServiceError('Erreur lors de la génération des suggestions', 'INTERNAL');
  }

  return typeof data === 'number' ? data : generated.length;
}
