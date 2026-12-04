-- ===========================================================================
-- Photos du menu : trois durcissements de l'audit Atfood.
--
-- 1. K1.6 - dish_photo_drafts. La politique unique "Admins manage own tenant
--    drafts" (FOR ALL) ne liait pas `created_by` a l'appelant : un membre
--    pouvait creer un brouillon attribue a un collegue. Elle est remplacee par
--    quatre politiques : lecture, modification et suppression INCHANGEES
--    (droit menu.edit sur le restaurant), insertion qui exige en plus
--    `created_by = auth.uid()`, et created_by, tenant_id, id ne se modifient
--    plus (UPDATE accorde colonne par colonne). L'application iOS envoie deja son propre
--    identifiant (SupabaseNetworking.swift, createDraft) ; le web n'ecrit pas
--    dans cette table.
--
-- 2. K1.7 - menu_items.image_uploaded_by (UUID du compte qui a envoye la
--    photo) etait lisible par anon. Verifie avant d'ecrire ce fichier :
--      - aucune lecture anon du web ne la demande ni ne fait `select *` sur
--        menu_items (vitrine : listes de colonnes explicites ; les `*` restants
--        sont des pages admin, en authenticated) ;
--      - aucune vue ne lit menu_items ; la seule fonction executable par anon
--        qui la lit (get_orders_for_tracking) est security definer ;
--      - le temps reel (realtime.apply_rls) filtre deja colonne par colonne
--        avec has_column_privilege : la colonne disparait du message, le reste
--        arrive.
--    Le droit de TABLE est donc remplace, pour anon, par un droit sur chaque
--    colonne sauf image_uploaded_by. authenticated ne change pas.
--    ATTENTION pour la suite : une colonne AJOUTEE a menu_items ne sera pas
--    lisible par anon sans `GRANT SELECT (colonne) ON public.menu_items TO
--    anon`. Le test pgTAP photos_menu_durcissement.test.sql echoue tant
--    qu'une colonne autre que image_uploaded_by n'est pas accordee.
--
-- 3. K1.12 - bucket storage `menu-items` : file_size_limit = 5 Mo et
--    allowed_mime_types = jpeg, png, webp. Compatible avec tous les envois :
--    iOS envoie du JPEG (1600 px, qualite 0,8, bien sous 5 Mo) ; le web passe
--    par /api/upload qui refuse deja au-dela de 5 Mo et hors de ces trois
--    types (controle des octets magiques), et l'onboarding compresse en JPEG.
--    Ces valeurs etaient deja posees en production a la main (relu le
--    2026-12-04) : ce fichier les versionne.
--
-- Idempotent : rejouable sans effet. Sans schema storage (base pgTAP), le
-- point 3 est saute avec un avis.
-- Retour arriere : supabase/retour-arriere/20261204170000_retour_audit_atfood_db.sql
-- ===========================================================================


-- ---------------------------------------------------------------------------
-- 1. Brouillons de photos : l'auteur est l'appelant
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Admins manage own tenant drafts" ON public.dish_photo_drafts;

DROP POLICY IF EXISTS "Admins read own tenant drafts" ON public.dish_photo_drafts;
CREATE POLICY "Admins read own tenant drafts" ON public.dish_photo_drafts
  FOR SELECT TO authenticated
  USING (public.has_tenant_write_permission(tenant_id, 'menu.edit'));

DROP POLICY IF EXISTS "Admins create own drafts" ON public.dish_photo_drafts;
CREATE POLICY "Admins create own drafts" ON public.dish_photo_drafts
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_tenant_write_permission(tenant_id, 'menu.edit')
    AND created_by = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS "Admins update own tenant drafts" ON public.dish_photo_drafts;
CREATE POLICY "Admins update own tenant drafts" ON public.dish_photo_drafts
  FOR UPDATE TO authenticated
  USING (public.has_tenant_write_permission(tenant_id, 'menu.edit'))
  WITH CHECK (public.has_tenant_write_permission(tenant_id, 'menu.edit'));

-- L'auteur ne se reattribue pas apres coup : UPDATE seulement sur les colonnes
-- de travail, jamais sur created_by, tenant_id ni id (personne ne fait d'UPDATE
-- aujourd'hui : l'app iOS insere, lit et supprime).
REVOKE UPDATE ON public.dish_photo_drafts FROM authenticated;
GRANT UPDATE (status, attached_menu_item_id, public_url, storage_path, exif_taken_at, device_id, updated_at)
  ON public.dish_photo_drafts TO authenticated;

DROP POLICY IF EXISTS "Admins delete own tenant drafts" ON public.dish_photo_drafts;
CREATE POLICY "Admins delete own tenant drafts" ON public.dish_photo_drafts
  FOR DELETE TO authenticated
  USING (public.has_tenant_write_permission(tenant_id, 'menu.edit'));

-- ---------------------------------------------------------------------------
-- 2. menu_items : anon lit toutes les colonnes sauf image_uploaded_by
-- ---------------------------------------------------------------------------
DO $colonnes$
DECLARE
  v_colonnes text;
BEGIN
  SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) INTO v_colonnes
  FROM pg_catalog.pg_attribute AS a
  WHERE a.attrelid = 'public.menu_items'::regclass
    AND a.attnum > 0 AND NOT a.attisdropped
    AND a.attname <> 'image_uploaded_by';

  REVOKE SELECT ON public.menu_items FROM anon;
  EXECUTE format('GRANT SELECT (%s) ON public.menu_items TO anon', v_colonnes);
  -- Un droit de colonne laisse d'un etat precedent serait encore un acces.
  REVOKE SELECT (image_uploaded_by) ON public.menu_items FROM anon;
END
$colonnes$;

-- ---------------------------------------------------------------------------
-- 3. Bucket menu-items : taille et types bornes
-- ---------------------------------------------------------------------------
DO $bucket$
BEGIN
  IF to_regclass('storage.buckets') IS NULL THEN
    RAISE NOTICE 'schema storage absent : bucket menu-items non modifie';
    RETURN;
  END IF;
  UPDATE storage.buckets
     SET file_size_limit = 5242880,
         allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']
   WHERE id = 'menu-items';
END
$bucket$;

