import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isMerchantMethod, MERCHANT_METHOD_IDS } from '../methods';

/**
 * Lot 3 (F.4) : la liste "compte marchand" vit a DEUX endroits, la base
 * (`private.moyens_compte_marchand`) et l'application. Ce test lit la migration
 * pour qu'elles ne divergent jamais.
 */
describe('moyens du compte marchand : parite application / base', () => {
  const sql = readFileSync(
    // Derniere definition de la fonction (ajout de Moov Money, ordre 2026-12-05).
    'supabase/migrations/20261205173000_reference_paiement_mobile_money.sql',
    'utf8',
  );
  const body = sql.slice(sql.indexOf('FUNCTION private.moyens_compte_marchand()'));
  const listed = /ARRAY\[([^\]]*)\]/.exec(body)?.[1] ?? '';
  const sqlIds = [...listed.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);

  it('la base et l application listent les memes moyens, dans le meme ordre', () => {
    expect(sqlIds.length).toBeGreaterThan(0);
    expect(sqlIds).toEqual([...MERCHANT_METHOD_IDS]);
  });

  it('especes et carte ne sont jamais du compte marchand (temoin negatif)', () => {
    expect(isMerchantMethod('cash')).toBe(false);
    expect(isMerchantMethod('card')).toBe(false);
    expect(isMerchantMethod('orange_money')).toBe(true);
    expect(isMerchantMethod('moov_money')).toBe(true);
  });
});
