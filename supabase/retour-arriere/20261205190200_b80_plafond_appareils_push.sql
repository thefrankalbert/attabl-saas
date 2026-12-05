-- Retour arriere de 20261205190200_b80_plafond_appareils_push.sql.
--
-- PROCEDURE : appliquer ce fichier en entier, ordre de deploiement
-- indifferent (la route garde son propre plafond).
--
-- Effet : un membre peut de nouveau depasser 5 appareils par insertion directe
-- PostgREST, par deux inscriptions simultanees, ou en
-- deplacant ses appareils d'un de ses restaurants a l'autre (UPDATE tenant_id). Aucune donnee perdue.
BEGIN;

DROP TRIGGER IF EXISTS push_subscriptions_proprietaire_fige ON public.push_subscriptions;
DROP FUNCTION IF EXISTS private.push_subscriptions_proprietaire_fige();
DROP TRIGGER IF EXISTS push_subscriptions_plafond_appareils ON public.push_subscriptions;
DROP FUNCTION IF EXISTS private.push_subscriptions_plafond_appareils();

COMMIT;
