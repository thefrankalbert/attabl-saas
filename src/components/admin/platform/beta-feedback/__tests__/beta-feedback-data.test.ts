import { describe, it, expect } from 'vitest';
import type { BetaFeedbackRow } from '@/services/beta-feedback.service';
import {
  ALL,
  NONE,
  NO_EXPERIENCE_FILTER,
  NO_IDEA_FILTER,
  computeStats,
  filterExperiences,
  filterIdeas,
  splitRows,
} from '../beta-feedback-data';

function row(over: Partial<BetaFeedbackRow>): BetaFeedbackRow {
  return {
    id: 'id',
    created_at: '2026-12-05T10:00:00Z',
    prenom: 'Awa',
    type_commerce: 'restaurant',
    type_retour: 'experience',
    note_globale: 4,
    fonctions_testees: [],
    appareil: 'iphone',
    ce_qui_plait: null,
    ce_qui_coince: null,
    gravite: null,
    ecran: null,
    continuer: 'oui',
    frein: null,
    avis_prix: 'correct',
    titre: null,
    description: null,
    importance: null,
    recontact: false,
    whatsapp: null,
    statut: 'nouveau',
    note_interne: null,
    traite_le: null,
    ...over,
  };
}

const idee = (over: Partial<BetaFeedbackRow>) =>
  row({
    type_retour: 'fonctionnalite',
    note_globale: null,
    appareil: null,
    continuer: null,
    avis_prix: null,
    titre: 'Photo des plats',
    description: 'Une photo par plat',
    importance: 'utile',
    ...over,
  });

describe('splitRows', () => {
  it('range chaque retour dans sa sorte, sans en perdre', () => {
    const { experiences, ideas } = splitRows([row({ id: 'a' }), idee({ id: 'b' })]);
    expect(experiences.map((r) => r.id)).toEqual(['a']);
    expect(ideas.map((r) => r.id)).toEqual(['b']);
  });
});

describe('computeStats', () => {
  it('moyenne a une decimale, blocages et nouveaux (les idees comptent dans les nouveaux)', () => {
    const s = computeStats([
      row({ note_globale: 5 }),
      row({ note_globale: 4, gravite: 'genant', statut: 'traite' }),
      row({ note_globale: 4, statut: 'traite' }),
      idee({}),
    ]);
    expect(s.averageNote).toBe(4.3);
    expect(s.experienceCount).toBe(3);
    expect(s.blockedCount).toBe(1);
    expect(s.newCount).toBe(2);
  });

  it('sans experience, pas de moyenne (et non 0)', () => {
    expect(computeStats([idee({})]).averageNote).toBeNull();
    expect(computeStats([]).averageNote).toBeNull();
  });
});

describe('filterExperiences', () => {
  const rows = splitRows([
    row({ id: '1', prenom: 'Awa', note_globale: 5, ce_qui_plait: 'Le menu QR' }),
    row({ id: '2', prenom: 'Moussa', note_globale: 2, gravite: 'bloquant', ecran: 'Caisse' }),
    row({ id: '3', prenom: 'Fatou', note_globale: 2, statut: 'traite' }),
  ]).experiences;
  const ids = (f: Partial<typeof NO_EXPERIENCE_FILTER>) =>
    filterExperiences(rows, { ...NO_EXPERIENCE_FILTER, ...f }).map((r) => r.id);

  it('sans filtre, tout passe', () => {
    expect(ids({})).toEqual(['1', '2', '3']);
  });
  it('par note', () => {
    expect(ids({ note: '2' })).toEqual(['2', '3']);
  });
  it('par blocage : aucun blocage, ou une gravite', () => {
    expect(ids({ blocage: NONE })).toEqual(['1', '3']);
    expect(ids({ blocage: 'bloquant' })).toEqual(['2']);
    expect(ids({ blocage: 'mineur' })).toEqual([]);
  });
  it('par statut et par recherche (prenom, texte, ecran)', () => {
    expect(ids({ status: 'traite' })).toEqual(['3']);
    expect(ids({ query: 'mouss' })).toEqual(['2']);
    expect(ids({ query: 'menu qr' })).toEqual(['1']);
    expect(ids({ query: 'caisse' })).toEqual(['2']);
    expect(ids({ query: 'introuvable' })).toEqual([]);
  });
});

describe('filterIdeas', () => {
  const rows = splitRows([
    idee({ id: 'a', titre: 'Photo des plats', importance: 'utile' }),
    idee({ id: 'b', titre: 'Tickets bilingues', importance: 'indispensable', statut: 'en_cours' }),
  ]).ideas;
  const ids = (f: Partial<typeof NO_IDEA_FILTER>) =>
    filterIdeas(rows, { ...NO_IDEA_FILTER, ...f }).map((r) => r.id);

  it('filtre par importance, statut et titre', () => {
    expect(ids({})).toEqual(['a', 'b']);
    expect(ids({ importance: 'indispensable' })).toEqual(['b']);
    expect(ids({ status: 'en_cours' })).toEqual(['b']);
    expect(ids({ query: 'bilingue' })).toEqual(['b']);
    expect(ids({ importance: ALL, query: 'zzz' })).toEqual([]);
  });
});
