import { describe, it, expect } from 'vitest';
import { buildScopes, ingredientsByScope, scopeIds, scopeKey } from '../types';
import type { RecipeLine } from '../types';

describe('recipe sections (stock lot A)', () => {
  it('a section key gives back the size or the supplement it stands for', () => {
    expect(scopeIds(scopeKey(null, null))).toEqual({ variant_id: null, modifier_id: null });
    expect(scopeIds(scopeKey('v1', null))).toEqual({ variant_id: 'v1', modifier_id: null });
    expect(scopeIds(scopeKey(null, 'm1'))).toEqual({ variant_id: null, modifier_id: 'm1' });
  });

  it('lists the base first, then sizes, then supplements', () => {
    const scopes = buildScopes({
      sizes: [{ id: 'v1', name: 'Grand' }],
      supplements: [{ id: 'm1', name: '+ fromage' }],
    });
    expect(scopes.map((s) => [s.kind, s.name])).toEqual([
      ['base', ''],
      ['size', 'Grand'],
      ['supplement', '+ fromage'],
    ]);
  });

  it('counts an ingredient as used per section only', () => {
    const line = (scope: string): RecipeLine => ({
      lineId: scope,
      ingredient_id: 'farine',
      ingredient_name: 'Farine',
      unit: 'g',
      quantity_needed: 1,
      notes: '',
      scope,
    });
    const used = ingredientsByScope([line(''), line('v:v1')]);
    expect(used.get('')?.has('farine')).toBe(true);
    expect(used.get('v:v1')?.has('farine')).toBe(true);
    expect(used.get('m:m1')).toBeUndefined();
  });
});
