import { describe, it, expect } from 'vitest';
import { isKitchenScreenUrl } from '../sw-kitchen-reload';

describe('isKitchenScreenUrl', () => {
  it.each([
    'https://radisson.attabl.com/admin/kitchen',
    'https://radisson.attabl.com/admin/kitchen/',
    'https://attabl.com/sites/x/admin/kitchen',
    'https://attabl.com/sites/x/admin/kitchen?zone=bar',
  ])('ecran cuisine: %s', (url) => {
    expect(isKitchenScreenUrl(url)).toBe(true);
  });

  it.each([
    'https://radisson.attabl.com/admin/orders',
    'https://radisson.attabl.com/admin/kitchen/foo',
    'https://attabl.com/sites/x/admin/orders',
    'https://attabl.com/admin/kitchenette',
    'pas une adresse',
    '',
  ])('autre ecran ou adresse invalide: %s', (url) => {
    expect(isKitchenScreenUrl(url)).toBe(false);
  });
});
