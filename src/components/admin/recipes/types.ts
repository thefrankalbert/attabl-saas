import type { Recipe, RecipeScopes } from '@/types/inventory.types';

export interface MenuItem {
  id: string;
  name: string;
  category_id: string | null;
  is_available: boolean;
}

export interface RecipeLine {
  lineId: string;
  ingredient_id: string;
  ingredient_name: string;
  unit: string;
  quantity_needed: number | string;
  notes: string;
  /** Section de la fiche : voir `scopeKey`. */
  scope: string;
}

/** Section de la fiche : la base du plat, une taille ou un supplement. */
export interface RecipeScope {
  key: string;
  kind: 'base' | 'size' | 'supplement';
  name: string;
}

export const BASE_SCOPE = '';

/** '' pour la base, 'v:<id>' pour une taille, 'm:<id>' pour un supplement. */
export function scopeKey(variantId: string | null, modifierId: string | null): string {
  if (variantId) return `v:${variantId}`;
  if (modifierId) return `m:${modifierId}`;
  return BASE_SCOPE;
}

export function buildScopes(scopes: RecipeScopes): RecipeScope[] {
  return [
    { key: BASE_SCOPE, kind: 'base', name: '' },
    ...scopes.sizes.map((s) => ({
      key: scopeKey(s.id, null),
      kind: 'size' as const,
      name: s.name,
    })),
    ...scopes.supplements.map((m) => ({
      key: scopeKey(null, m.id),
      kind: 'supplement' as const,
      name: m.name,
    })),
  ];
}

/** Lignes d'edition d'une fiche lue en base, chacune dans sa section. */
export function linesFromRecipes(recipes: Recipe[], unknownName: string): RecipeLine[] {
  return recipes.map((r) => ({
    lineId: newLineId(),
    ingredient_id: r.ingredient_id,
    ingredient_name: r.ingredient?.name || unknownName,
    unit: r.ingredient?.unit || '',
    quantity_needed: r.quantity_needed,
    notes: r.notes || '',
    scope: scopeKey(r.variant_id, r.modifier_id),
  }));
}

/** Articles deja utilises dans chaque section. */
export function ingredientsByScope(lines: RecipeLine[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const line of lines) {
    if (!map.has(line.scope)) map.set(line.scope, new Set());
    map.get(line.scope)!.add(line.ingredient_id);
  }
  return map;
}

export function scopeIds(key: string): { variant_id: string | null; modifier_id: string | null } {
  return {
    variant_id: key.startsWith('v:') ? key.slice(2) : null,
    modifier_id: key.startsWith('m:') ? key.slice(2) : null,
  };
}

export type RecipeFilter = 'with' | 'without';

export const EMPTY_RECIPE_IDS = new Set<string>();

export function newLineId(): string {
  return `line-${crypto.randomUUID()}`;
}

export function parseQuantity(value: number | string): number {
  if (value === '' || value === null || value === undefined) return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}
