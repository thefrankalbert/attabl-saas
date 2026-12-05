-- Retours des testeurs de la beta (formulaire public /beta/retours). ADDITIVE.
--
-- CE QUE CETTE MIGRATION AJOUTE, sans retirer aucun acces :
--   une table `beta_feedback` qui recoit les retours du formulaire public
--   (deux sortes : `experience`, le recit d'un essai, et `fonctionnalite`, une
--   idee nouvelle) et leur etat de traitement (nouveau, en cours, traite, ecarte) avec une note
--   interne. Table de plateforme : aucune colonne tenant_id, elle n'appartient
--   a aucun restaurant.
--
-- SECURITE, choix delibere : AUCUNE insertion par les cles publiques.
--   La cle anon est publique. Une politique d'insertion pour `anon` laisserait
--   n'importe qui ecrire directement par PostgREST, en contournant la limite de
--   debit, le pot de miel et la validation zod du serveur. L'insertion passe
--   donc UNIQUEMENT par l'action serveur `actionSubmitBetaFeedback`, qui ecrit
--   avec le client service_role APRES ces trois controles. Pour anon et
--   authenticated, la table est fermee en ecriture d'insertion.
--
--   Lecture, modification et suppression : super administrateur seulement,
--   via `public.is_super_admin()` (exige un jeton aal2, donc la double
--   authentification). Les droits de colonne limitent la modification aux
--   champs de traitement : le texte du testeur n'est jamais reecrit.
--
-- Rejouable : table et index en IF NOT EXISTS, politiques supprimees puis
-- recreees.
--
-- Retour arriere (aucune autre table ne depend de celle-ci) :
--   DROP TABLE IF EXISTS public.beta_feedback;
--   DROP FUNCTION IF EXISTS public.beta_feedback_traitement();

BEGIN;

CREATE TABLE IF NOT EXISTS public.beta_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Aucun caractere de controle (retour a la ligne compris) dans les champs
  -- courts : ils sont recopies tels quels dans les fiches de l'atelier.
  prenom text NOT NULL CHECK (char_length(btrim(prenom)) BETWEEN 1 AND 60 AND prenom !~ '[[:cntrl:]]'),
  type_commerce text NOT NULL
    CHECK (type_commerce IN ('restaurant', 'hotel', 'bar_cafe', 'boulangerie', 'autre')),
  -- experience = recit de l'essai ; fonctionnalite = idee nouvelle.
  type_retour text NOT NULL CHECK (type_retour IN ('experience', 'fonctionnalite')),

  -- Champs de l'experience.
  note_globale smallint CHECK (note_globale IS NULL OR note_globale BETWEEN 1 AND 5),
  fonctions_testees text[] NOT NULL DEFAULT '{}' CHECK (
    fonctions_testees <@ ARRAY['menu_qr', 'commandes', 'caisse', 'cuisine', 'stock', 'rapports', 'equipe', 'reglages']::text[]
  ),
  appareil text CHECK (appareil IS NULL OR appareil IN ('iphone', 'android', 'ordinateur', 'tablette')),
  -- Textes longs : retours a la ligne (\n, \r, tabulation) permis, rien d'autre.
  ce_qui_plait text CHECK (
    ce_qui_plait IS NULL OR (char_length(ce_qui_plait) <= 2000 AND ce_qui_plait !~ '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]')
  ),
  ce_qui_coince text CHECK (
    ce_qui_coince IS NULL OR (char_length(ce_qui_coince) <= 2000 AND ce_qui_coince !~ '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]')
  ),
  -- NULL = aucun blocage rencontre.
  gravite text CHECK (gravite IS NULL OR gravite IN ('bloquant', 'genant', 'mineur')),
  ecran text CHECK (ecran IS NULL OR (char_length(ecran) <= 120 AND ecran !~ '[[:cntrl:]]')),

  -- Champs de l'idee.
  titre text CHECK (titre IS NULL OR (char_length(btrim(titre)) BETWEEN 3 AND 120 AND titre !~ '[[:cntrl:]]')),
  description text CHECK (
    description IS NULL OR (
      char_length(btrim(description)) BETWEEN 10 AND 4000
      AND description !~ '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]'
    )
  ),
  importance text CHECK (importance IS NULL OR importance IN ('indispensable', 'utile', 'bonus')),

  recontact boolean NOT NULL DEFAULT false,
  -- Indicatif obligatoire : le lien wa.me de la console en a besoin.
  whatsapp text CHECK (whatsapp IS NULL OR whatsapp ~ '^\+[0-9][0-9 ]{5,19}$'),
  statut text NOT NULL DEFAULT 'nouveau'
    CHECK (statut IN ('nouveau', 'en_cours', 'traite', 'ecarte')),
  note_interne text CHECK (note_interne IS NULL OR char_length(note_interne) <= 4000),
  traite_le timestamptz,
  traite_par uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  -- Un numero sans accord de recontact n'a rien a faire en base (minimisation).
  CONSTRAINT beta_feedback_whatsapp_si_recontact CHECK (whatsapp IS NULL OR recontact),
  -- Chaque sorte porte ses champs obligatoires, et seulement les siens.
  CONSTRAINT beta_feedback_champs_par_sorte CHECK (
    (type_retour = 'experience'
      AND note_globale IS NOT NULL AND appareil IS NOT NULL
      AND titre IS NULL AND description IS NULL AND importance IS NULL)
    OR
    (type_retour = 'fonctionnalite'
      AND titre IS NOT NULL AND description IS NOT NULL AND importance IS NOT NULL
      AND note_globale IS NULL AND appareil IS NULL AND fonctions_testees = '{}'
      AND ce_qui_plait IS NULL AND ce_qui_coince IS NULL AND gravite IS NULL AND ecran IS NULL)
  )
);

COMMENT ON TABLE public.beta_feedback IS
  'Retours des testeurs de la beta. Insertion par le serveur seulement (service_role apres limite de debit et validation). Lecture et traitement: super administrateur aal2.';

CREATE INDEX IF NOT EXISTS idx_beta_feedback_created_at
  ON public.beta_feedback (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_beta_feedback_statut
  ON public.beta_feedback (statut);
CREATE INDEX IF NOT EXISTS idx_beta_feedback_type_retour
  ON public.beta_feedback (type_retour);
CREATE INDEX IF NOT EXISTS idx_beta_feedback_traite_par
  ON public.beta_feedback (traite_par);

ALTER TABLE public.beta_feedback ENABLE ROW LEVEL SECURITY;

-- Les privileges par defaut du schema public donnent tout a anon et
-- authenticated sur une table neuve : on repart de zero.
REVOKE ALL ON public.beta_feedback FROM PUBLIC, anon, authenticated;
-- DELETE : aucun ecran ne supprime aujourd'hui ; le droit (borne au super
-- administrateur) existe pour un effacement sur demande d'un testeur (RGPD).
GRANT SELECT, DELETE ON public.beta_feedback TO authenticated;
-- Seuls le statut et la note se modifient ; traite_le, traite_par et l'effacement
-- du numero sont poses par le declencheur ci-dessous, jamais par le client.
GRANT UPDATE (statut, note_interne) ON public.beta_feedback TO authenticated;
GRANT ALL ON public.beta_feedback TO service_role;

-- Traitement : date et auteur poses seulement au PASSAGE vers traite/ecarte
-- (un simple ajout de note ne reecrit pas la date d'origine), effaces au retour
-- vers nouveau/en_cours. Minimisation : le numero WhatsApp n'a plus d'usage une
-- fois le retour traite ou ecarte, il est efface a ce moment-la.
-- SECURITY INVOKER (par defaut) : auth.uid() est celui de l'appelant.
CREATE OR REPLACE FUNCTION public.beta_feedback_traitement()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $fn$
BEGIN
  IF NEW.statut IN ('traite', 'ecarte') THEN
    IF OLD.statut NOT IN ('traite', 'ecarte') THEN
      NEW.traite_le := now();
      NEW.traite_par := auth.uid();
    END IF;
    NEW.whatsapp := NULL;
  ELSE
    NEW.traite_le := NULL;
    NEW.traite_par := NULL;
  END IF;
  RETURN NEW;
END;
$fn$;

REVOKE EXECUTE ON FUNCTION public.beta_feedback_traitement() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS beta_feedback_traitement ON public.beta_feedback;
CREATE TRIGGER beta_feedback_traitement
  BEFORE UPDATE OF statut ON public.beta_feedback
  FOR EACH ROW EXECUTE FUNCTION public.beta_feedback_traitement();

DROP POLICY IF EXISTS "Super admin: lecture des retours beta" ON public.beta_feedback;
CREATE POLICY "Super admin: lecture des retours beta" ON public.beta_feedback
  FOR SELECT TO authenticated
  USING ((SELECT public.is_super_admin()));

DROP POLICY IF EXISTS "Super admin: traitement des retours beta" ON public.beta_feedback;
CREATE POLICY "Super admin: traitement des retours beta" ON public.beta_feedback
  FOR UPDATE TO authenticated
  USING ((SELECT public.is_super_admin()))
  WITH CHECK ((SELECT public.is_super_admin()));

DROP POLICY IF EXISTS "Super admin: suppression des retours beta" ON public.beta_feedback;
CREATE POLICY "Super admin: suppression des retours beta" ON public.beta_feedback
  FOR DELETE TO authenticated
  USING ((SELECT public.is_super_admin()));

COMMIT;
