-- Audit securite du 2026-12-04, constat S6, et contre-audit C1 : partie
-- RETRAIT D'ACCES, a appliquer APRES que le code de la PR soit servi. Le code
-- servi ecrit desormais le journal par le client service_role
-- (src/services/audit.service.ts) ; applique avant, les ecritures de journal
-- du code ENCORE servi (client de session) seraient refusees.
--
-- POURQUOI. Tout membre pouvait inserer par PostgREST des lignes au contenu
-- libre dans `audit_log`. Le contre-audit a montre qu'une fonction bornee
-- avec un plafond par personne ne suffisait pas : un membre pouvait saturer
-- le plafond par appels directs et faire disparaitre en silence la trace de
-- ses vraies actions (offert, suppressions). Decision : le journal s'ecrit
-- par le SERVEUR seulement. Apres ce fichier, ni authenticated ni anon n'ont
-- de droit d'ecriture ; service_role et les fonctions SECURITY DEFINER
-- (cancel_comp) ne sont pas concernes. Le declencheur
-- audit_log_auteur_session reste en place comme defense en profondeur.
--
-- Contre-audit (2026-12-04) : les droits UPDATE, DELETE et TRUNCATE donnes
-- par defaut a authenticated sont retires aussi. Aucune politique UPDATE ou
-- DELETE n'existe sur audit_log (le RLS les refusait deja), mais TRUNCATE
-- ignore le RLS : un droit qui ne doit pas exister sur un journal de preuve.
-- Personne n'en est prive : le code ne fait que lire (session) et inserer
-- (service_role) ; les suppressions en cascade d'un restaurant et les
-- fonctions SECURITY DEFINER ne passent pas par les droits de authenticated.
--
-- Retour arriere : GRANT INSERT, UPDATE, DELETE, TRUNCATE ON public.audit_log
-- TO authenticated; puis recreer la politique "Admins can insert audit logs"
-- (supabase/schema.sql d'avant cette migration).

BEGIN;

DROP POLICY IF EXISTS "Admins can insert audit logs" ON public.audit_log;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.audit_log FROM authenticated, anon;

COMMIT;
