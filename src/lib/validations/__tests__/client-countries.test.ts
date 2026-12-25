import { describe, expect, it } from 'vitest';
import { resolveTenantTimezone } from '@/lib/timezones';
import { CLIENT_COUNTRIES, findClientCountry } from '../platform-client.schema';

describe('pays proposes a l inscription et dans la console', () => {
  it.each([
    ['Burkina Faso', 'XOF', 'Africa/Ouagadougou'],
    ["Côte d'Ivoire", 'XOF', 'Africa/Abidjan'],
    ['Sénégal', 'XOF', 'Africa/Dakar'],
    ['Mali', 'XOF', 'Africa/Bamako'],
    ['Niger', 'XOF', 'Africa/Niamey'],
    ['Togo', 'XOF', 'Africa/Lome'],
    ['Bénin', 'XOF', 'Africa/Porto-Novo'],
    ['Cameroun', 'XAF', 'Africa/Douala'],
    ['Gabon', 'XAF', 'Africa/Libreville'],
    ['Tchad', 'XAF', 'Africa/Ndjamena'],
    ['Congo-Brazzaville', 'XAF', 'Africa/Brazzaville'],
  ])('%s : %s, %s', (name, currency, timezone) => {
    expect(CLIENT_COUNTRIES.find((c) => c.name === name)?.currency).toBe(currency);
    expect(resolveTenantTimezone({ country: name })).toBe(timezone);
  });

  it('la liste ne contient rien d autre', () => {
    expect(CLIENT_COUNTRIES).toHaveLength(11);
  });

  it('Niger et Nigeria ne se confondent jamais', () => {
    expect(findClientCountry('niger')?.name).toBe('Niger');
    expect(findClientCountry('Nigeria')).toBeUndefined();
    expect(findClientCountry('Nigéria')).toBeUndefined();
  });
});
