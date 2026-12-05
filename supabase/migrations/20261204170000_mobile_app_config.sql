-- ===========================================================================
-- Configuration de l'application mobile, lue au lancement (garde de version).
--
-- CONTRAT FIXE (l'application iOS Atfood est codee dessus) :
--   public.mobile_app_config(platform text primary key check in ('ios'),
--     min_version text not null, store_url text, updated_at timestamptz)
--   lecture : anon et authenticated ; ecriture : service_role seulement.
--   ligne initiale : ('ios', '1.0.0', null).
--
-- L'application lit `GET /rest/v1/mobile_app_config?platform=eq.ios` avec la
-- cle publique, avant toute connexion : la lecture anon est donc voulue. La
-- table ne contient aucune donnee personnelle ni de restaurant.
--
-- Idempotent : rejouable sans effet (la ligne initiale n'ecrase pas une
-- version minimale deja relevee).
--
-- Retour arriere : supabase/retour-arriere/20261204170000_retour_audit_atfood_db.sql
-- ===========================================================================


CREATE TABLE IF NOT EXISTS public.mobile_app_config (
  platform    text PRIMARY KEY CHECK (platform IN ('ios')),
  min_version text NOT NULL,
  store_url   text,
  updated_at  timestamptz DEFAULT now()
);

ALTER TABLE public.mobile_app_config ENABLE ROW LEVEL SECURITY;

-- Supabase accorde par defaut tous les droits aux roles d'API sur une table
-- neuve du schema public : on les retire, puis on rend la seule lecture.
REVOKE ALL ON public.mobile_app_config FROM anon, authenticated;
GRANT SELECT ON public.mobile_app_config TO anon, authenticated;
GRANT ALL ON public.mobile_app_config TO service_role;

DROP POLICY IF EXISTS "Lecture publique de la configuration mobile" ON public.mobile_app_config;
CREATE POLICY "Lecture publique de la configuration mobile" ON public.mobile_app_config
  FOR SELECT TO anon, authenticated USING (true);

INSERT INTO public.mobile_app_config (platform, min_version, store_url)
VALUES ('ios', '1.0.0', NULL)
ON CONFLICT (platform) DO NOTHING;

COMMENT ON TABLE public.mobile_app_config IS
  'Garde de version de l''application mobile, lue au lancement (anon). Ecriture: service_role.';

