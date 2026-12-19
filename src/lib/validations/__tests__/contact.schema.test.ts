import { describe, it, expect } from 'vitest';
import { contactSchema, CONTACT_MAX } from '../contact.schema';

const valide = {
  name: 'Awa Ouedraogo',
  email: 'awa@example.com',
  message: 'Bonjour, je voudrais une demonstration.',
};

describe('contactSchema', () => {
  it('accepte un formulaire complet', () => {
    expect(contactSchema.safeParse(valide).success).toBe(true);
  });

  it('refuse un nom fait seulement d espaces', () => {
    const r = contactSchema.safeParse({ ...valide, name: '  ' });
    expect(r.success).toBe(false);
  });

  it('refuse un message fait seulement d espaces', () => {
    const r = contactSchema.safeParse({ ...valide, message: ' '.repeat(10) });
    expect(r.success).toBe(false);
  });

  it('compte la longueur apres suppression des espaces autour', () => {
    const r = contactSchema.safeParse({ ...valide, message: '   court   ' });
    expect(r.success).toBe(false);
  });

  it('rend le nom sans espaces autour', () => {
    const r = contactSchema.safeParse({ ...valide, name: '  Awa  ' });
    expect(r.success && r.data.name).toBe('Awa');
  });

  // Audit securite du 2026-12-13 (L4-B2): bornes et caracteres de controle.
  it.each(['name', 'company', 'date', 'message'] as const)(
    'accepte %s a la longueur maximale et refuse un caractere de plus',
    (champ) => {
      const max = CONTACT_MAX[champ];
      expect(contactSchema.safeParse({ ...valide, [champ]: 'a'.repeat(max) }).success).toBe(true);
      expect(contactSchema.safeParse({ ...valide, [champ]: 'a'.repeat(max + 1) }).success).toBe(
        false,
      );
    },
  );

  it('refuse une adresse plus longue que 254 caracteres', () => {
    const email = `${'a'.repeat(64)}@${'b'.repeat(190)}.com`;
    expect(contactSchema.safeParse({ ...valide, email }).success).toBe(false);
  });

  it.each(['name', 'company', 'date'] as const)('refuse un retour a la ligne dans %s', (champ) => {
    expect(contactSchema.safeParse({ ...valide, [champ]: 'Le\nJardin' }).success).toBe(false);
  });

  it('refuse un caractere de controle dans le message', () => {
    const message = 'Bonjour, je voudrais\u0007 une demonstration.';
    expect(contactSchema.safeParse({ ...valide, message }).success).toBe(false);
  });

  it('garde les retours a la ligne et la tabulation dans le message', () => {
    const message = 'Bonjour,\r\n\tje voudrais une demonstration.';
    expect(contactSchema.safeParse({ ...valide, message }).success).toBe(true);
  });
});
