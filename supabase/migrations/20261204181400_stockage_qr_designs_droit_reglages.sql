-- ============================================================================
-- Audit securite du 2026-12-04, point V3 (politiques du stockage lues en
-- production le 2026-12-04, en lecture seule). RETRAIT D'ACCES : a appliquer
-- APRES que le code de la PR soit servi (ordre ecrit en tete de la PR).
--
-- CE QUE LA LECTURE A MONTRE. Les politiques d'ecriture de l'espace
-- `qr-designs` (ajout, modification, suppression) n'exigent qu'une ligne
-- `admin_users` du restaurant du dossier : ni `is_active`, ni `deleted_at`,
-- ni double authentification, ni droit. Meme defaut que S5 : un employe
-- desactive ou retire, ou un simple serveur, peut deposer, remplacer ou
-- supprimer des images dans le dossier de son restaurant par l'API directe.
-- Les espaces `menu-items` et `tenant-sounds` sont deja bornes par un droit.
--
-- PERSONNE N'EN EST PRIVE. Aucun code ne lit ni n'ecrit cet espace (recherche
-- dans src/ le 2026-12-04 : 0 resultat ; les 10 fichiers presents datent au
-- plus tard du 2026-05-03 et sont tous ranges sous un dossier de restaurant).
-- L'espace reste public : ses fichiers restent servis par leur adresse.
--
-- LA CORRECTION. Meme forme que `tenant-sounds` (20261124151100) : dossier au
-- format UUID et `settings.edit` sur ce restaurant (proprietaire et gerant,
-- comme la gestion des QR), sinon refus.
--
-- Pas de BEGIN/COMMIT : un seul bloc DO, atomique, que le test pgTAP rejoue
-- tel quel dans sa propre transaction. Le schema `storage` n'existe ni sur le
-- banc de test ni en CI : garde d'existence, comme 20261124151100.
--
-- Retour arriere : recreer les trois politiques "Tenants can ... QR designs"
-- avec la condition lue en production (annexe de supabase/schema.sql).
-- ============================================================================

DO $do$
DECLARE
  reglages constant text :=
    $q$bucket_id = 'qr-designs' AND CASE
       WHEN (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         THEN public.has_tenant_write_permission(((storage.foldername(name))[1])::uuid, 'settings.edit')
       ELSE false
     END$q$;
BEGIN
  IF to_regclass('storage.objects') IS NULL THEN
    RAISE NOTICE 'schema storage absent : politiques qr-designs non modifiees';
    RETURN;
  END IF;

  EXECUTE 'DROP POLICY IF EXISTS "Tenants can upload QR designs" ON storage.objects';
  EXECUTE 'CREATE POLICY "Tenants can upload QR designs" ON storage.objects FOR INSERT TO authenticated WITH CHECK ('
    || reglages || ')';
  EXECUTE 'DROP POLICY IF EXISTS "Tenants can update QR designs" ON storage.objects';
  EXECUTE 'CREATE POLICY "Tenants can update QR designs" ON storage.objects FOR UPDATE TO authenticated USING ('
    || reglages || ') WITH CHECK (' || reglages || ')';
  EXECUTE 'DROP POLICY IF EXISTS "Tenants can delete QR designs" ON storage.objects';
  EXECUTE 'CREATE POLICY "Tenants can delete QR designs" ON storage.objects FOR DELETE TO authenticated USING ('
    || reglages || ')';
END
$do$;
