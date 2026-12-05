-- Retour arriere de 20261205170000_roles_lot4_b_taille_equipe.sql.
--
-- PROCEDURE : appliquer ce fichier en entier juste AVANT de remettre l'ancien
-- code (celui d'avant la PR B), pendant que le nouveau code est encore servi,
-- puis revenir au code immediatement. Le nouveau code lit `taille_equipe` :
-- il tombe en 42703 sur les pages Equipe, Reglages et tableau de bord, et sur
-- la reprise d'un onboarding en cours, pendant la minute du retour, ce qui est acceptable pour un retour d'urgence et
-- preferable a des onboardings bloques.
--
-- Perte assumee : les tailles repondues. Elles ne servent qu'aux suggestions
-- de postes, aucun droit n'en depend.
--
-- Les trois types ajoutes par la PR B (street, bakery, dark_kitchen) ne sont
-- pas des objets de schema, mais l'ANCIEN code les refuse a l'onboarding
-- (enum a 6 types) : un restaurant dont l'onboarding n'est pas fini resterait
-- bloque a la premiere sauvegarde. Les deux UPDATE ci-dessous les ramenent a
-- 'other' (seulement les onboardings non finis : apres l'onboarding, l'ancien
-- code accepte toute chaine dans Reglages, et getSegmentFamily retombe sur
-- 'food').
BEGIN;

UPDATE public.tenants
   SET establishment_type = 'other'
 WHERE establishment_type IN ('street', 'bakery', 'dark_kitchen')
   AND onboarding_completed IS NOT TRUE;

UPDATE public.onboarding_progress p
   SET draft = jsonb_set(p.draft, '{establishmentType}', '"other"'::jsonb)
 WHERE p.draft ->> 'establishmentType' IN ('street', 'bakery', 'dark_kitchen')
   AND p.completed IS NOT TRUE;

ALTER TABLE public.tenants DROP CONSTRAINT IF EXISTS tenants_taille_equipe_check;
ALTER TABLE public.tenants DROP COLUMN IF EXISTS taille_equipe;

COMMIT;
