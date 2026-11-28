import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveTenantTimezone } from '@/lib/timezones';
import { findTimezoneDrift } from '../tenant-timezone-drift';

const ligne = (country: string | null, timezone: string, id = 'r1') => ({
  id,
  slug: `resto-${id}`,
  country,
  timezone,
});

describe('findTimezoneDrift', () => {
  it('signale un restaurant stocke en Africa/Douala dont le pays est le Burkina Faso', () => {
    const [ecart] = findTimezoneDrift([ligne('Burkina Faso', 'Africa/Douala')]);

    expect(ecart).toMatchObject({
      id: 'r1',
      timezone: 'Africa/Douala',
      expected: 'Africa/Ouagadougou',
    });
  });

  it('ne signale pas un restaurant coherent (temoin)', () => {
    expect(findTimezoneDrift([ligne('Burkina Faso', 'Africa/Ouagadougou')])).toEqual([]);
  });

  it('seuls les ecarts sortent d un lot mixte', () => {
    const lot = [
      ligne('Burkina Faso', 'Africa/Douala', 'a'),
      ligne('Cameroun', 'Africa/Douala', 'b'),
      ligne(null, 'Africa/Abidjan', 'c'),
    ];
    expect(findTimezoneDrift(lot).map((r) => r.id)).toEqual(['a']);
  });

  it('sans pays, le fuseau attendu est le defaut de l application (Abidjan), pas celui du defaut SQL', () => {
    // Constat: la base met Africa/Douala par defaut, les ecrans resolvent
    // Africa/Abidjan sans pays. Un restaurant sans pays est donc signale.
    const [ecart] = findTimezoneDrift([ligne(null, 'Africa/Douala')]);
    expect(ecart?.expected).toBe(resolveTenantTimezone({ country: null }));
    expect(ecart?.expected).toBe('Africa/Abidjan');
  });

  it.each(["Côte d'Ivoire", ' Sénégal ', 'cameroun'])(
    'la variante brute %j se resout comme resolveTenantTimezone',
    (pays) => {
      const attendu = resolveTenantTimezone({ country: pays });
      // Coherent avec le calcul de l ecran: aucun ecart.
      expect(findTimezoneDrift([ligne(pays, attendu)])).toEqual([]);
      // Et un fuseau different est signale avec CE fuseau attendu.
      const autre = attendu === 'Pacific/Auckland' ? 'Africa/Douala' : 'Pacific/Auckland';
      expect(findTimezoneDrift([ligne(pays, autre)])[0]?.expected).toBe(attendu);
    },
  );

  it('les variantes accentuees ne retombent pas toutes sur le defaut (le test aurait un angle mort)', () => {
    expect(resolveTenantTimezone({ country: "Côte d'Ivoire" })).toBe('Africa/Abidjan');
    expect(resolveTenantTimezone({ country: ' Sénégal ' })).toBe('Africa/Dakar');
  });
});

describe('defaut SQL de tenants.timezone', () => {
  it('est le fuseau de resolveTenantTimezone pour le Cameroun (pays par defaut)', () => {
    const sql = readFileSync(
      join(process.cwd(), 'supabase/migrations/20261128130000_lot2_a_lectures_argent_additif.sql'),
      'utf8',
    );
    const m = sql.match(/ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT '([^']+)'/);

    expect(m).not.toBeNull();
    expect(m?.[1]).toBe(resolveTenantTimezone({ country: 'Cameroun' }));
    // Temoin: un pays d'un autre fuseau ne donne pas le defaut SQL.
    expect(m?.[1]).not.toBe(resolveTenantTimezone({ country: 'Burkina Faso' }));
  });
});
