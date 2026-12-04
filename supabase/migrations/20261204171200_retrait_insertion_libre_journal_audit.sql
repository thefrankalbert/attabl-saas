-- Audit securite du 2026-12-04, constat S6, partie RETRAIT D'ACCES : a
-- appliquer APRES que le code de la PR soit servi (le code ecrit desormais
-- par public.ecrire_journal_audit, ajoutee par 20261204170100). Appliquee
-- avant, les ecritures de journal du code encore servi seraient refusees.
--
-- POURQUOI. Tout membre pouvait inserer par PostgREST des lignes au contenu
-- libre dans `audit_log`. Apres ce fichier, le role authenticated n'ecrit
-- plus que par la fonction bornee ; service_role et les fonctions SECURITY
-- DEFINER (cancel_comp) ne sont pas concernes.
--
-- Retour arriere : GRANT INSERT ON public.audit_log TO authenticated; puis
-- recreer la politique "Admins can insert audit logs" (supabase/schema.sql).

BEGIN;

DROP POLICY IF EXISTS "Admins can insert audit logs" ON public.audit_log;
REVOKE INSERT ON public.audit_log FROM authenticated, anon;

COMMIT;
