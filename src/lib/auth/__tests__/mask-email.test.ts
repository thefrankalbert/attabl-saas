import { describe, expect, it } from 'vitest';
import { maskEmail } from '../mask-email';

describe('maskEmail', () => {
  it('premiere lettre, ***, domaine entier', () => {
    expect(maskEmail('fatou.diallo@gmail.com')).toBe('f***@gmail.com');
    expect(maskEmail('a@b.test')).toBe('a***@b.test');
  });

  it('ne rend jamais le nom entier', () => {
    expect(maskEmail('fatou.diallo@gmail.com')).not.toContain('fatou');
  });

  it('adresse sans nom ou sans @: tout est masque', () => {
    expect(maskEmail('@gmail.com')).toBe('***');
    expect(maskEmail('pas-une-adresse')).toBe('***');
  });
});
