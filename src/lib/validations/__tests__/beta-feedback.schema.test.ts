import { describe, it, expect } from 'vitest';
import { betaFeedbackSchema, betaFeedbackUpdateSchema } from '../beta-feedback.schema';

const valide = {
  prenom: 'Awa',
  typeCommerce: 'restaurant',
  appareil: 'android',
  typeRetour: 'bug',
  ecran: 'Caisse',
  description: 'Le bouton Payer ne repond pas.',
  gravite: 'bloquant',
  recontact: true,
  whatsapp: '+226 70 00 00 00',
} as const;

describe('betaFeedbackSchema', () => {
  it('accepte un retour complet', () => {
    const r = betaFeedbackSchema.safeParse(valide);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.whatsapp).toBe('+226 70 00 00 00');
  });

  it('accepte un retour sans ecran ni whatsapp', () => {
    const r = betaFeedbackSchema.safeParse({
      ...valide,
      ecran: undefined,
      recontact: false,
      whatsapp: undefined,
    });
    expect(r.success).toBe(true);
  });

  it('refuse un prenom vide', () => {
    expect(betaFeedbackSchema.safeParse({ ...valide, prenom: '   ' }).success).toBe(false);
  });

  it('refuse une description trop courte', () => {
    expect(betaFeedbackSchema.safeParse({ ...valide, description: 'court' }).success).toBe(false);
  });

  it('refuse un numero whatsapp invalide', () => {
    expect(betaFeedbackSchema.safeParse({ ...valide, whatsapp: 'abc' }).success).toBe(false);
  });

  it('ne bloque pas sur un numero invalide reste dans un champ cache (recontact decoche)', () => {
    const r = betaFeedbackSchema.safeParse({
      ...valide,
      recontact: false,
      whatsapp: '70 00 00 00',
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.whatsapp).toBeUndefined();
    // Temoin : le meme numero est refuse quand le recontact est coche.
    expect(
      betaFeedbackSchema.safeParse({ ...valide, recontact: true, whatsapp: '70 00 00 00' }).success,
    ).toBe(false);
  });

  it('refuse un caractere de controle C1 (U+0085), comme la base', () => {
    expect(betaFeedbackSchema.safeParse({ ...valide, prenom: 'A\u0085b' }).success).toBe(false);
    expect(betaFeedbackSchema.safeParse({ ...valide, prenom: 'A\u00efcha' }).success).toBe(true);
  });

  it('efface le numero quand le recontact est refuse', () => {
    const r = betaFeedbackSchema.safeParse({ ...valide, recontact: false });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.whatsapp).toBeUndefined();
  });

  it('transforme un ecran vide en undefined', () => {
    const r = betaFeedbackSchema.safeParse({ ...valide, ecran: '  ' });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.ecran).toBeUndefined();
  });

  it('refuse un retour a la ligne dans le prenom', () => {
    expect(betaFeedbackSchema.safeParse({ ...valide, prenom: 'Awa\nBa' }).success).toBe(false);
  });

  it('refuse un caractere de controle dans l ecran', () => {
    expect(betaFeedbackSchema.safeParse({ ...valide, ecran: 'x\ntype: rapport' }).success).toBe(
      false,
    );
  });

  it('accepte les retours a la ligne et tabulations dans la description', () => {
    const r = betaFeedbackSchema.safeParse({
      ...valide,
      description: 'Premiere ligne.\r\nSeconde ligne\tavec tab.',
    });
    expect(r.success).toBe(true);
  });

  it('refuse un caractere de controle dans la description', () => {
    expect(
      betaFeedbackSchema.safeParse({ ...valide, description: 'Le bouton \u0007 ne repond pas.' })
        .success,
    ).toBe(false);
    expect(
      betaFeedbackSchema.safeParse({ ...valide, description: 'Le bouton \u0000 ne repond pas.' })
        .success,
    ).toBe(false);
  });

  it('refuse un numero sans indicatif', () => {
    expect(betaFeedbackSchema.safeParse({ ...valide, whatsapp: '70 00 00 00' }).success).toBe(
      false,
    );
  });

  it('accepte un numero avec indicatif et un recontact sans numero', () => {
    expect(betaFeedbackSchema.safeParse({ ...valide, whatsapp: '+22670000000' }).success).toBe(
      true,
    );
    expect(betaFeedbackSchema.safeParse({ ...valide, whatsapp: undefined }).success).toBe(true);
  });

  it('refuse une valeur hors liste', () => {
    expect(betaFeedbackSchema.safeParse({ ...valide, gravite: 'critique' }).success).toBe(false);
  });
});

describe('betaFeedbackUpdateSchema', () => {
  it('accepte un identifiant uuid', () => {
    const r = betaFeedbackUpdateSchema.safeParse({
      id: '3f1b6a52-8f4e-4c1a-9d2e-0a1b2c3d4e5f',
      statut: 'traite',
      noteInterne: '',
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.noteInterne).toBeNull();
  });

  it('refuse un id qui n est pas un uuid', () => {
    expect(betaFeedbackUpdateSchema.safeParse({ id: '12', statut: 'traite' }).success).toBe(false);
  });
});
