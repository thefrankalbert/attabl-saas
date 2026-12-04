-- Audit securite du 2026-12-04, constat S4. RETRAIT D'ACCES : a appliquer
-- APRES que le code de la PR soit servi (ordre ecrit en tete de la PR).
--
-- POURQUOI. "Tenant admins can view tenant sessions" ouvrait a TOUT membre
-- (get_my_tenant_ids, sans condition de droit) les adresses IP, appareils et
-- horaires de connexion de toute l'equipe, proprietaire compris.
--
-- PERSONNE N'EN A BESOIN (verifie dans le code le 2026-12-04) : l'application
-- ne lit jamais `user_sessions`. Elle y ecrit a la connexion
-- (src/app/auth/callback/route.ts, politique "Users can insert own sessions")
-- et la purge par le cron de retention (service_role). La politique
-- "Users can view own sessions" reste : chacun lit ses propres sessions.
--
-- Retour arriere : recreer la politique (definition dans supabase/schema.sql).

BEGIN;

DROP POLICY IF EXISTS "Tenant admins can view tenant sessions" ON public.user_sessions;

COMMIT;
