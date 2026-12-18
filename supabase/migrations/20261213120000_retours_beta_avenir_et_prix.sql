-- Retours de la beta : trois questions de plus dans le parcours "Mon experience"
-- (validees par le proprietaire le 2026-12-12). ADDITIVE.
--
-- CE QUE CETTE MIGRATION AJOUTE, sans retirer aucun acces :
--   trois colonnes NULLABLES sur `beta_feedback`.
--   - continuer : "Allez-vous continuer a l'utiliser ?" (oui, peut_etre, non) ;
--   - frein     : "Qu'est-ce qui vous en empecherait ?" (prix, complique, manque,
--                 internet, materiel), seulement si la reponse n'est pas "oui" ;
--   - avis_prix : "A <prix Starter> par mois, c'est pour vous..." (correct,
--                 un_peu_cher, trop_cher).
--   Les retours deja recus gardent NULL : aucune ligne existante n'est touchee,
--   aucune contrainte existante n'est modifiee.
--
-- SECURITE : RLS, politiques, droits et declencheur INCHANGES. Les droits de
-- modification de `authenticated` restent bornes a (statut, note_interne) : les
-- reponses du testeur ne sont jamais reecrites. L'insertion reste reservee au
-- serveur (service_role apres limite de debit, pot de miel et zod).
--
-- Rejouable : colonnes en IF NOT EXISTS, contraintes supprimees puis recreees.
--
-- Retour arriere :
--   ALTER TABLE public.beta_feedback
--     DROP CONSTRAINT IF EXISTS beta_feedback_avenir_par_sorte,
--     DROP COLUMN IF EXISTS continuer,
--     DROP COLUMN IF EXISTS frein,
--     DROP COLUMN IF EXISTS avis_prix;

BEGIN;

ALTER TABLE public.beta_feedback
  ADD COLUMN IF NOT EXISTS continuer text,
  ADD COLUMN IF NOT EXISTS frein text,
  ADD COLUMN IF NOT EXISTS avis_prix text;

ALTER TABLE public.beta_feedback
  DROP CONSTRAINT IF EXISTS beta_feedback_continuer_check,
  DROP CONSTRAINT IF EXISTS beta_feedback_frein_check,
  DROP CONSTRAINT IF EXISTS beta_feedback_avis_prix_check,
  DROP CONSTRAINT IF EXISTS beta_feedback_avenir_par_sorte;

ALTER TABLE public.beta_feedback
  ADD CONSTRAINT beta_feedback_continuer_check
    CHECK (continuer IS NULL OR continuer IN ('oui', 'peut_etre', 'non')),
  ADD CONSTRAINT beta_feedback_frein_check
    CHECK (frein IS NULL OR frein IN ('prix', 'complique', 'manque', 'internet', 'materiel')),
  ADD CONSTRAINT beta_feedback_avis_prix_check
    CHECK (avis_prix IS NULL OR avis_prix IN ('correct', 'un_peu_cher', 'trop_cher')),
  -- Une idee ne porte aucune de ces reponses ; un frein n'a de sens que si la
  -- personne ne compte pas (ou pas surement) continuer. `continuer IS NOT NULL`
  -- explicite : sans lui, un frein sans continuer donnerait NULL, que CHECK accepte.
  ADD CONSTRAINT beta_feedback_avenir_par_sorte CHECK (
    (type_retour = 'experience' OR (continuer IS NULL AND frein IS NULL AND avis_prix IS NULL))
    AND (frein IS NULL OR (continuer IS NOT NULL AND continuer IN ('peut_etre', 'non')))
  );

COMMIT;
