-- Retour arriere de 20261205100000_k713_retrait_execution_delete_my_account.sql.
-- ROUVRE LE CONSTAT K7.13 (suppression de compte sans second facteur) : a
-- n'appliquer que si un appelant `authenticated` oublie est casse en production.
BEGIN;

GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;

COMMIT;
