import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from './errors';
import type { RecipeScopes } from '@/types/inventory.types';

/** Tailles et supplements d'un plat : les sections de sa fiche technique (stock lot A). */
export function createRecipeScopesService(supabase: SupabaseClient) {
  return {
    async getRecipeScopesForItem(menuItemId: string, tenantId: string): Promise<RecipeScopes> {
      const [variantsRes, modifiersRes] = await Promise.all([
        supabase
          .from('item_price_variants')
          .select('id, variant_name_fr')
          .eq('menu_item_id', menuItemId)
          .eq('tenant_id', tenantId)
          .order('sort_order'),
        supabase
          .from('item_modifiers')
          .select('id, name')
          .eq('menu_item_id', menuItemId)
          .eq('tenant_id', tenantId)
          .order('display_order'),
      ]);
      const failed = variantsRes.error ?? modifiersRes.error;
      if (failed) throw new ServiceError('Erreur chargement des tailles', 'INTERNAL', failed);
      return {
        sizes: (variantsRes.data ?? []).map((v) => ({ id: v.id, name: v.variant_name_fr })),
        supplements: (modifiersRes.data ?? []).map((m) => ({ id: m.id, name: m.name })),
      };
    },
  };
}
