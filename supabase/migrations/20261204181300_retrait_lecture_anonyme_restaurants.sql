-- Audit securite du 2026-12-04, constat S7. RETRAIT D'ACCES : a appliquer
-- APRES que le code de la PR soit servi (ordre ecrit en tete de la PR).
--
-- POURQUOI. "Public can read active tenants" donnait, avec la cle publique
-- presente dans le JavaScript du site, la liste de tous les restaurants
-- clients en une requete (nom, adresse, domaine, nombre de tables...).
--
-- PERSONNE N'EN A BESOIN (verifie le 2026-12-04) :
--   - application : aucune lecture anonyme de `tenants`. La vitrine, le
--     sous-domaine, le domaine personnalise et le proxy passent par
--     src/lib/cache.ts (service_role) ; le plan du site et les invitations
--     aussi ; /api/coupons/validate par get_tenant_by_slug (SECURITY DEFINER) ;
--   - base : aucune politique ni vue ne lit `tenants` dans un sous-select, et
--     les fonctions appelables sans connexion qui le lisent sont SECURITY
--     DEFINER (storefront_tenant_visible, get_tenant_by_slug...) ;
--   - stockage : aucune politique de storage.objects ne lit `tenants`
--     (lu en production le 2026-12-04, annexe de supabase/schema.sql).
-- Les droits par colonne d'anon restent : sans politique, ils ne rendent
-- aucune ligne.
--
-- Retour arriere : CREATE POLICY "Public can read active tenants" ON
-- public.tenants FOR SELECT TO anon USING (is_active = true);

BEGIN;

DROP POLICY IF EXISTS "Public can read active tenants" ON public.tenants;

COMMIT;
