import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from '@/services/errors';
import type {
  BetaFeedbackInput,
  BetaFeedbackUpdateInput,
  Appareil,
  Gravite,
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
  appareil: Appareil;
  type_retour: TypeRetour;
  ecran: string | null;
  description: string;
  gravite: Gravite;
  recontact: boolean;
  whatsapp: string | null;
  statut: StatutRetour;
  note_interne: string | null;
  traite_le: string | null;
}

const COLONNES =
  'id, created_at, prenom, type_commerce, appareil, type_retour, ecran, description, gravite, recontact, whatsapp, statut, note_interne, traite_le';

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
        appareil: input.appareil,
        type_retour: input.typeRetour,
        ecran: input.ecran ?? null,
        description: input.description,
        gravite: input.gravite,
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
     * Statut et note seulement. La date et l'auteur du traitement, et
     * l'effacement du numero WhatsApp, sont poses en base par le declencheur
     * `beta_feedback_traitement` (le client n'a pas le droit de les ecrire).
     */
    async update(input: BetaFeedbackUpdateInput): Promise<void> {
      const { error, count } = await supabase
        .from('beta_feedback')
        .update({ statut: input.statut, note_interne: input.noteInterne }, { count: 'exact' })
        .eq('id', input.id);
      if (error) throw new ServiceError('Mise a jour du retour impossible', 'INTERNAL', error);
      // PostgREST ne leve rien quand la RLS ou l'id ne laisse passer aucune ligne.
      if (!count) throw new ServiceError('Retour introuvable', 'NOT_FOUND');
    },
  };
}
