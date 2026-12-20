-- Reglage du restaurant : afficher les illustrations ATTABL sur les categories
-- (true, par defaut) ou seulement ses photos et icones (false).
--
-- A APPLIQUER AVANT le code qui la lit : getCachedTenant la selectionne.
-- Retour arriere (apres retrait du code) :
--   ALTER TABLE public.tenants DROP COLUMN category_illustrations;

BEGIN;

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS category_illustrations boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.tenants.category_illustrations IS
  'false = le menu client n''affiche aucune illustration de categorie, seulement photos et icones.';

-- `tenants` est en droits par colonne. Rien a anon : la vitrine lit par le
-- cache serveur.
GRANT SELECT (category_illustrations), UPDATE (category_illustrations)
  ON public.tenants TO authenticated;

COMMIT;
