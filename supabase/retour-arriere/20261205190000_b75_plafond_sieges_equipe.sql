-- Retour arriere de 20261205190000_b75_plafond_sieges_equipe.sql.
--
-- PROCEDURE : appliquer ce fichier en entier. Aucun code ne depend du
-- declencheur (le code garde ses propres controles canAddAdmin/canAddStaff),
-- l'ordre avec un deploiement est donc indifferent.
--
-- Effet : la course entre deux ajouts simultanes de membres redevient
-- possible (formule depassee d'une place), et la plateforme peut de nouveau
-- debloquer ou restaurer un membre au-dela de la formule. Aucune donnee perdue.
--
-- Depuis MIG5 (20261206020000), la famille de siege se lit par
-- private.famille_siege(text[], boolean) (sans `role`) : elle est retiree aussi.
BEGIN;

DROP TRIGGER IF EXISTS zz_admin_users_plafond_sieges ON public.admin_users;
DROP FUNCTION IF EXISTS private.admin_users_plafond_sieges();
DROP FUNCTION IF EXISTS private.famille_siege(text[], text);
DROP FUNCTION IF EXISTS private.famille_siege(text[], boolean);

COMMIT;
