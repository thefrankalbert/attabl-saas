-- Refonte des roles, LOT 4, PR B (ADDITIVE). Conception : conception-prB.md,
-- section 1.
--
-- CE QUE CETTE MIGRATION AJOUTE, sans retirer aucun acces :
--   La taille de l'equipe, demandee a l'onboarding ("Combien de personnes y
--   travaillent, vous compris ?") et modifiable dans Reglages > Identite.
--   Trois tranches : '1-2', '3-7', '8+'. NULL = pas encore repondu (tous les
--   restaurants existants) : aucune suggestion de postes n'est faite.
--   Elle sert UNIQUEMENT a proposer des postes de depart dans l'ecran Equipe.
--   Elle ne donne et ne retire aucun droit.
--
-- DROITS. Meme regime que `establishment_type` : lecture et ecriture par
-- `authenticated` (l'ecriture reste bornee par la politique
-- "Settings managers can update own tenant", droit `settings.edit`), aucun
-- droit `anon` (la vitrine n'en a pas besoin). Le test
-- supabase/tests/rls/tenants_column_grants.test.sql liste la colonne.
--
-- ORDRE. Appliquer AVANT le code de la PR B : le nouveau code lit la colonne
-- (ecran Equipe, Reglages, tableau de bord) et recevrait 42703 (colonne
-- inconnue) sans elle. 42501 ne viendrait que d'une colonne presente sans le
-- droit de lecture.
-- L'ancien code ne la lit pas : la migration seule ne change rien a l'ecran.
--
-- Rejouable : colonne en IF NOT EXISTS, contrainte sous garde pg_constraint.
-- ADD COLUMN sans valeur par defaut : changement de catalogue seulement, pas
-- de reecriture de la table. La pose de la contrainte relit `tenants` (petite
-- table) sous verrou bref.
--
-- Retour arriere (procedure dans le fichier) :
--   supabase/retour-arriere/20261205170000_roles_lot4_b_taille_equipe.sql

BEGIN;

ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS taille_equipe text;

DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conname = 'tenants_taille_equipe_check'
                    AND conrelid = 'public.tenants'::regclass) THEN
    ALTER TABLE public.tenants
      ADD CONSTRAINT tenants_taille_equipe_check
      CHECK (taille_equipe IS NULL OR taille_equipe IN ('1-2', '3-7', '8+'));
  END IF;
END
$do$;

COMMENT ON COLUMN public.tenants.taille_equipe IS
  'Taille de l equipe, proprietaire compris, en tranche (1-2, 3-7, 8+). NULL = non renseignee. Sert seulement a proposer des postes de depart dans l ecran Equipe (lot 4 des roles, PR B). Ne donne aucun droit.';

GRANT SELECT (taille_equipe), UPDATE (taille_equipe) ON public.tenants TO authenticated;

COMMIT;
