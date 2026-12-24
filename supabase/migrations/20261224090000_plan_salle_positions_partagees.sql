-- Plan de salle : la position des tables est partagee entre les appareils du
-- restaurant. Avant, elle vivait dans le navigateur de celui qui avait place les
-- tables (localStorage).
--
-- Colonnes plutot que table a part : une table a une seule position, et les
-- droits existent deja (UPDATE sur `tables` reserve a has_tenant_floor_permission).
--
-- A APPLIQUER AVANT le code qui les lit.
-- Retour arriere (apres retrait du code) :
--   ALTER TABLE public.tables DROP COLUMN plan_x, DROP COLUMN plan_y;

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.tables
  ADD COLUMN IF NOT EXISTS plan_x integer,
  ADD COLUMN IF NOT EXISTS plan_y integer;

ALTER TABLE public.tables DROP CONSTRAINT IF EXISTS tables_plan_position_check;
ALTER TABLE public.tables ADD CONSTRAINT tables_plan_position_check CHECK (
  (plan_x IS NULL AND plan_y IS NULL)
  OR (
    plan_x IS NOT NULL AND plan_y IS NOT NULL
    AND plan_x BETWEEN 0 AND 4000 AND plan_y BETWEEN 0 AND 4000
  )
);

COMMENT ON COLUMN public.tables.plan_x IS
  'Position horizontale (px) sur le plan de salle ; NULL = placement automatique.';
COMMENT ON COLUMN public.tables.plan_y IS
  'Position verticale (px) sur le plan de salle ; NULL = placement automatique.';

COMMIT;
