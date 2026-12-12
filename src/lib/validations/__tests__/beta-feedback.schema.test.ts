import { describe, it, expect } from 'vitest';
import { betaFeedbackSchema, betaFeedbackUpdateSchema } from '../beta-feedback.schema';

const experience = {
  typeRetour: 'experience',
  noteGlobale: 4,
  fonctionsTestees: ['menu_qr', 'caisse'],
  appareil: 'android',
  ceQuiPlait: 'Le menu QR est clair.',
  ceQuiCoince: 'Le bouton Payer ne repond pas.',
  gravite: 'bloquant',
  ecran: 'Caisse',
  continuer: 'peut_etre',
  frein: 'prix',
  avisPrix: 'un_peu_cher',
  prenom: 'Awa',
  typeCommerce: 'restaurant',
  recontact: true,
  whatsapp: '+226 70 00 00 00',
} as const;

const idee = {
  typeRetour: 'fonctionnalite',
  titre: 'Tickets de cuisine bilingues',
  description: 'Imprimer chaque ticket en francais et en anglais.',
  importance: 'utile',
  prenom: 'Awa',
  typeCommerce: 'hotel',
  recontact: false,
} as const;

describe('betaFeedbackSchema : experience', () => {
  it('accepte une experience complete', () => {
    const r = betaFeedbackSchema.safeParse(experience);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.whatsapp).toBe('+226 70 00 00 00');
  });

  it('accepte une experience sans blocage : gravite et ecran absents', () => {
    const r = betaFeedbackSchema.safeParse({
      ...experience,
      gravite: undefined,
      ecran: '  ',
      fonctionsTestees: [],
    });
    expect(r.success).toBe(true);
    if (r.success && r.data.typeRetour === 'experience') {
      expect(r.data.gravite).toBeUndefined();
      expect(r.data.ecran).toBeUndefined();
    }
  });

  it('refuse une note manquante, puis 6 et 0 (temoin : 1 et 5 passent)', () => {
    expect(betaFeedbackSchema.safeParse({ ...experience, noteGlobale: undefined }).success).toBe(
      false,
    );
    expect(betaFeedbackSchema.safeParse({ ...experience, noteGlobale: 6 }).success).toBe(false);
    expect(betaFeedbackSchema.safeParse({ ...experience, noteGlobale: 0 }).success).toBe(false);
    expect(betaFeedbackSchema.safeParse({ ...experience, noteGlobale: 1 }).success).toBe(true);
    expect(betaFeedbackSchema.safeParse({ ...experience, noteGlobale: 5 }).success).toBe(true);
  });

  it('refuse une fonction inconnue', () => {
    expect(
      betaFeedbackSchema.safeParse({ ...experience, fonctionsTestees: ['menu_qr', 'drone'] })
        .success,
    ).toBe(false);
  });

  it('dedoublonne les fonctions testees', () => {
    const r = betaFeedbackSchema.safeParse({
      ...experience,
      fonctionsTestees: ['caisse', 'menu_qr', 'caisse'],
    });
    expect(r.success).toBe(true);
    if (r.success && r.data.typeRetour === 'experience') {
      expect(r.data.fonctionsTestees).toEqual(['caisse', 'menu_qr']);
    }
  });

  it('refuse un appareil manquant ou une gravite hors liste', () => {
    expect(betaFeedbackSchema.safeParse({ ...experience, appareil: undefined }).success).toBe(
      false,
    );
    expect(betaFeedbackSchema.safeParse({ ...experience, gravite: 'critique' }).success).toBe(
      false,
    );
  });

  it('accepte les retours a la ligne dans ce qui plait et ce qui coince', () => {
    const r = betaFeedbackSchema.safeParse({
      ...experience,
      ceQuiPlait: 'Premiere ligne.\r\nSeconde ligne\tavec tab.',
      ceQuiCoince: 'Un\nDeux',
    });
    expect(r.success).toBe(true);
  });

  it('refuse un caractere de controle dans ce qui coince et dans l ecran', () => {
    expect(
      betaFeedbackSchema.safeParse({ ...experience, ceQuiCoince: 'Le bouton \u0007 casse.' })
        .success,
    ).toBe(false);
    expect(betaFeedbackSchema.safeParse({ ...experience, ecran: 'x\ntype: rapport' }).success).toBe(
      false,
    );
  });
});

describe('betaFeedbackSchema : fonctionnalite', () => {
  it('accepte une idee valide', () => {
    expect(betaFeedbackSchema.safeParse(idee).success).toBe(true);
  });

  it('refuse une idee sans titre ou sans importance', () => {
    expect(betaFeedbackSchema.safeParse({ ...idee, titre: '  ' }).success).toBe(false);
    expect(betaFeedbackSchema.safeParse({ ...idee, importance: undefined }).success).toBe(false);
  });

  it('refuse une description trop courte', () => {
    expect(betaFeedbackSchema.safeParse({ ...idee, description: 'court' }).success).toBe(false);
  });

  it('refuse un retour a la ligne dans le titre, accepte \\n dans la description', () => {
    expect(betaFeedbackSchema.safeParse({ ...idee, titre: 'Deux\nlignes' }).success).toBe(false);
    expect(
      betaFeedbackSchema.safeParse({ ...idee, description: 'Premiere ligne.\nSeconde ligne ici.' })
        .success,
    ).toBe(true);
  });

  it('une idee ne porte pas les champs d experience : la note est ignoree', () => {
    const r = betaFeedbackSchema.safeParse({ ...idee, noteGlobale: 3 });
    expect(r.success).toBe(true);
    if (r.success) expect('noteGlobale' in r.data).toBe(false);
  });
});

describe('betaFeedbackSchema : avenir et prix', () => {
  it('exige continuer et avisPrix dans leurs listes', () => {
    expect(betaFeedbackSchema.safeParse({ ...experience, continuer: undefined }).success).toBe(
      false,
    );
    expect(betaFeedbackSchema.safeParse({ ...experience, continuer: 'jamais' }).success).toBe(
      false,
    );
    expect(betaFeedbackSchema.safeParse({ ...experience, avisPrix: undefined }).success).toBe(
      false,
    );
    expect(betaFeedbackSchema.safeParse({ ...experience, avisPrix: 'gratuit' }).success).toBe(
      false,
    );
  });

  it('frein : facultatif, borne a sa liste, ignore quand la personne continue', () => {
    expect(betaFeedbackSchema.safeParse({ ...experience, frein: undefined }).success).toBe(true);
    expect(betaFeedbackSchema.safeParse({ ...experience, frein: 'meteo' }).success).toBe(false);
    const r = betaFeedbackSchema.safeParse({ ...experience, continuer: 'oui', frein: 'prix' });
    expect(r.success).toBe(true);
    if (r.success && r.data.typeRetour === 'experience') expect(r.data.frein).toBeUndefined();
    const garde = betaFeedbackSchema.safeParse(experience);
    if (garde.success && garde.data.typeRetour === 'experience')
      expect(garde.data.frein).toBe('prix');
  });

  it('une idee ne porte pas ces reponses', () => {
    const r = betaFeedbackSchema.safeParse({ ...idee, continuer: 'oui', avisPrix: 'correct' });
    expect(r.success).toBe(true);
    if (r.success) {
      expect('continuer' in r.data).toBe(false);
      expect('avisPrix' in r.data).toBe(false);
    }
  });
});

describe('betaFeedbackSchema : champs communs', () => {
  it('refuse un prenom vide ou avec un caractere de controle (C1 compris)', () => {
    expect(betaFeedbackSchema.safeParse({ ...experience, prenom: '   ' }).success).toBe(false);
    expect(betaFeedbackSchema.safeParse({ ...experience, prenom: 'Awa\nBa' }).success).toBe(false);
    expect(betaFeedbackSchema.safeParse({ ...experience, prenom: 'A\u0085b' }).success).toBe(false);
    expect(betaFeedbackSchema.safeParse({ ...experience, prenom: 'A\u00efcha' }).success).toBe(
      true,
    );
  });

  it('refuse un numero whatsapp invalide quand le recontact est coche', () => {
    expect(betaFeedbackSchema.safeParse({ ...experience, whatsapp: 'abc' }).success).toBe(false);
    expect(betaFeedbackSchema.safeParse({ ...experience, whatsapp: '70 00 00 00' }).success).toBe(
      false,
    );
    expect(betaFeedbackSchema.safeParse({ ...experience, whatsapp: '+22670000000' }).success).toBe(
      true,
    );
  });

  it('ne bloque pas sur un numero invalide laisse sans recontact, et l efface', () => {
    const r = betaFeedbackSchema.safeParse({
      ...experience,
      recontact: false,
      whatsapp: '70 00 00 00',
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.whatsapp).toBeUndefined();
    // Temoin : le meme numero est refuse quand le recontact est coche.
    expect(
      betaFeedbackSchema.safeParse({ ...experience, recontact: true, whatsapp: '70 00 00 00' })
        .success,
    ).toBe(false);
  });

  it('efface un numero valide quand le recontact est refuse, sur une idee aussi', () => {
    const r = betaFeedbackSchema.safeParse({ ...idee, recontact: false, whatsapp: '+22670000000' });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.whatsapp).toBeUndefined();
  });

  it('accepte un recontact sans numero', () => {
    expect(
      betaFeedbackSchema.safeParse({ ...experience, recontact: true, whatsapp: undefined }).success,
    ).toBe(true);
  });

  it('refuse une sorte de retour inconnue', () => {
    expect(betaFeedbackSchema.safeParse({ ...experience, typeRetour: 'bug' }).success).toBe(false);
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
