import type { Importance } from '@/lib/validations/beta-feedback.schema';
import type { BetaFeedbackRow } from '@/services/beta-feedback.service';

/** Valeurs "pas de filtre" et "aucun blocage" des listes de filtres. */
export const ALL = 'tous';
export const NONE = 'aucun';

export interface ExperienceFilters {
  query: string;
  note: string;
  blocage: string;
  status: string;
}
export interface IdeaFilters {
  query: string;
  importance: string;
  status: string;
}

export const NO_EXPERIENCE_FILTER: ExperienceFilters = {
  query: '',
  note: ALL,
  blocage: ALL,
  status: ALL,
};
export const NO_IDEA_FILTER: IdeaFilters = { query: '', importance: ALL, status: ALL };

/** Une experience porte toujours sa note et son appareil (CHECK en base) : on les type tels. */
export type ExperienceRow = BetaFeedbackRow & { type_retour: 'experience' };
export type IdeaRow = BetaFeedbackRow & { type_retour: 'fonctionnalite' };

export function splitRows(rows: BetaFeedbackRow[]): {
  experiences: ExperienceRow[];
  ideas: IdeaRow[];
} {
  return {
    experiences: rows.filter((r): r is ExperienceRow => r.type_retour === 'experience'),
    ideas: rows.filter((r): r is IdeaRow => r.type_retour === 'fonctionnalite'),
  };
}

const has = (text: string | null, q: string) => (text ?? '').toLowerCase().includes(q);

export function filterExperiences(rows: ExperienceRow[], f: ExperienceFilters): ExperienceRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (f.note === ALL || String(r.note_globale) === f.note) &&
      (f.blocage === ALL || (f.blocage === NONE ? r.gravite === null : r.gravite === f.blocage)) &&
      (f.status === ALL || r.statut === f.status) &&
      (!q ||
        has(r.prenom, q) ||
        has(r.ce_qui_plait, q) ||
        has(r.ce_qui_coince, q) ||
        has(r.ecran, q)),
  );
}

export function filterIdeas(rows: IdeaRow[], f: IdeaFilters): IdeaRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (f.importance === ALL || r.importance === (f.importance as Importance)) &&
      (f.status === ALL || r.statut === f.status) &&
      (!q || has(r.prenom, q) || has(r.titre, q) || has(r.description, q)),
  );
}

export interface BetaStats {
  /** Moyenne des notes, une decimale ; null sans experience. */
  averageNote: number | null;
  experienceCount: number;
  blockedCount: number;
  newCount: number;
}

export function computeStats(rows: BetaFeedbackRow[]): BetaStats {
  const { experiences } = splitRows(rows);
  const notes = experiences.map((r) => r.note_globale ?? 0);
  return {
    averageNote: notes.length
      ? Math.round((notes.reduce((a, b) => a + b, 0) / notes.length) * 10) / 10
      : null,
    experienceCount: experiences.length,
    blockedCount: experiences.filter((r) => r.gravite !== null).length,
    newCount: rows.filter((r) => r.statut === 'nouveau').length,
  };
}
