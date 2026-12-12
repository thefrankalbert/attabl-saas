import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from '@/services/errors';
import type {
  BetaFeedbackInput,
  BetaFeedbackUpdateInput,
  Appareil,
  AvisPrix,
  Continuer,
  Fonction,
  Frein,
  Gravite,
  Importance,
  StatutRetour,
  TypeCommerce,
  TypeRetour,
} from '@/lib/validations/beta-feedback.schema';

/** Une ligne de `beta_feedback`, telle que la page d'administration la lit. */
export interface BetaFeedbackRow {
  id: string;
  created_at: string;
  prenom: string;
  type_commerce: TypeCommerce;
  type_retour: TypeRetour;
  // Experience (null pour une idee).
  note_globale: number | null;
  fonctions_testees: Fonction[];
  appareil: Appareil | null;
  ce_qui_plait: string | null;
  ce_qui_coince: string | null;
  gravite: Gravite | null;
  ecran: string | null;
  // Avenir et prix (null pour une idee et pour les retours d'avant ces questions).
  continuer: Continuer | null;
  frein: Frein | null;
  avis_prix: AvisPrix | null;
  // Idee (null pour une experience).
  titre: string | null;
  description: string | null;
  importance: Importance | null;
  recontact: boolean;
  whatsapp: string | null;
  statut: StatutRetour;
  note_interne: string | null;
  traite_le: string | null;
}

const COLONNES =
  'id, created_at, prenom, type_commerce, type_retour, note_globale, fonctions_testees, appareil, ce_qui_plait, ce_qui_coince, gravite, ecran, continuer, frein, avis_prix, titre, description, importance, recontact, whatsapp, statut, note_interne, traite_le';

/** Ce que recoit l'atelier local : tout sauf le numero et le suivi interne. */
export type BetaFeedbackExportRow = Omit<
  BetaFeedbackRow,
  'whatsapp' | 'statut' | 'note_interne' | 'traite_le'
>;

const EXPORT_COLONNES =
  'id, created_at, prenom, type_commerce, type_retour, note_globale, fonctions_testees, appareil, ce_qui_plait, ce_qui_coince, gravite, ecran, continuer, frein, avis_prix, titre, description, importance, recontact';

/** Colonnes propres a chaque sorte ; la base refuse celles de l'autre sorte. */
function colonnesParSorte(input: BetaFeedbackInput) {
  if (input.typeRetour === 'experience') {
    return {
      note_globale: input.noteGlobale,
      fonctions_testees: input.fonctionsTestees,
      appareil: input.appareil,
      ce_qui_plait: input.ceQuiPlait ?? null,
      ce_qui_coince: input.ceQuiCoince ?? null,
      gravite: input.gravite ?? null,
      ecran: input.ecran ?? null,
      continuer: input.continuer,
      frein: input.frein ?? null,
      avis_prix: input.avisPrix,
    };
  }
  return { titre: input.titre, description: input.description, importance: input.importance };
}

/**
 * Retours de la beta. Table de plateforme (pas de tenant_id).
 *
 * - `create` recoit le client service_role : la table est fermee a l'insertion
 *   pour les cles publiques (voir la migration 20261205200000), l'action
 *   serveur n'appelle `create` qu'apres limite de debit, pot de miel et zod.
 * - `list` et `update` recoivent le client de la session : la RLS
 *   (`is_super_admin()`, jeton aal2) est le second verrou derriere le garde
 *   applicatif.
 */
export function createBetaFeedbackService(supabase: SupabaseClient) {
  return {
    async create(input: BetaFeedbackInput): Promise<void> {
      const { error } = await supabase.from('beta_feedback').insert({
        prenom: input.prenom,
        type_commerce: input.typeCommerce,
        type_retour: input.typeRetour,
        ...colonnesParSorte(input),
        recontact: input.recontact,
        whatsapp: input.whatsapp ?? null,
      });
      if (error) throw new ServiceError('Enregistrement du retour impossible', 'INTERNAL', error);
    },

    async list(): Promise<BetaFeedbackRow[]> {
      // ponytail: tout charger, pagination serveur si les retours depassent quelques milliers.
      const { data, error } = await supabase
        .from('beta_feedback')
        .select(COLONNES)
        .order('created_at', { ascending: false })
        .limit(2000);
      if (error) throw new ServiceError('Lecture des retours impossible', 'INTERNAL', error);
      return (data as BetaFeedbackRow[] | null) ?? [];
    },

    /**
     * Export vers l'atelier local : les retours encore "nouveau", du plus ancien au plus
     * recent. JAMAIS le numero WhatsApp (minimisation : l'atelier n'en a pas besoin).
     */
    async listForExport(limit: number): Promise<BetaFeedbackExportRow[]> {
      const { data, error } = await supabase
        .from('beta_feedback')
        .select(EXPORT_COLONNES)
        .eq('statut', 'nouveau')
        .order('created_at', { ascending: true })
        .limit(limit);
      if (error) throw new ServiceError('Lecture des retours impossible', 'INTERNAL', error);
      return (data as BetaFeedbackExportRow[] | null) ?? [];
    },

    /**
     * Accuse de reception de l'atelier : les retours dont la fiche est ecrite passent
     * "en cours". Seuls ceux encore "nouveau" changent : un statut pose a la main par
     * le super administrateur n'est jamais ecrase. Renvoie le nombre de lignes passees.
     */
    async markExported(ids: string[]): Promise<number> {
      if (ids.length === 0) return 0;
      const { error, count } = await supabase
        .from('beta_feedback')
        .update({ statut: 'en_cours' }, { count: 'exact' })
        .in('id', ids)
        .eq('statut', 'nouveau');
      if (error) throw new ServiceError('Marquage des retours impossible', 'INTERNAL', error);
      return count ?? 0;
    },

    /**
     * Statut et note seulement. La date et l'auteur du traitement, et
     * l'effacement du numero WhatsApp, sont poses en base par le declencheur
     * `beta_feedback_traitement` (le client n'a pas le droit de les ecrire).
     */
    async update(input: BetaFeedbackUpdateInput): Promise<void> {
      const { error, count } = await supabase
        .from('beta_feedback')
        .update({ statut: input.statut, note_interne: input.noteInterne }, { count: 'exact' })
        .eq('id', input.id);
      if (error) throw new ServiceError('Mise à jour du retour impossible', 'INTERNAL', error);
      // PostgREST ne leve rien quand la RLS ou l'id ne laisse passer aucune ligne.
      if (!count) throw new ServiceError('Retour introuvable', 'NOT_FOUND');
    },
  };
}
