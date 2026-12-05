-- Audit securite Atfood du 2026-12-05, constat K7.13 (gravite Haute).
--
-- POURQUOI. public.delete_my_account() etait executable par tout
-- `authenticated`, sans controle aal2 ni connexion recente : quelqu'un qui
-- connait seulement le mot de passe d'un membre protege par double
-- authentification ouvrait une session aal1 et appelait
-- POST /rest/v1/rpc/delete_my_account : compte supprime sans le second facteur.
--
-- PERSONNE NE L'APPELLE PLUS (verifie le 2026-12-05) :
--   - application iOS : `rg delete_my_account App Packages` : 0 (depuis le
--     commit 06e7b9b, elle passe par POST /api/mobile/account-deletion, qui
--     exige aal2 pour un compte avec facteur et une connexion recente) ;
--   - web : aucun appel dans src/ (le service account-deletion.service.ts
--     supprime par l'API admin) ; aucune edge function dans le depot ;
--   - base : seule mention, un commentaire de private.garder_proprietaire.
-- service_role garde son droit (aucun appelant, sans jeton auth.uid() est
-- NULL et la fonction rend 'not_authenticated').
--
-- Retour arriere : supabase/retour-arriere/20261205100000_k713_retrait_execution_delete_my_account.sql
-- Idempotent : rejouable sans effet.

BEGIN;

REVOKE EXECUTE ON FUNCTION public.delete_my_account() FROM PUBLIC, anon, authenticated;

COMMIT;
