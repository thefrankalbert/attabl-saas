-- Donner le poste owner a un restaurant qui n'en a plus, par un operateur.
--
-- POURQUOI. private.garder_proprietaire() refusait TOUT octroi du poste owner
-- par UPDATE, a tout le monde, service_role compris. C'est voulu pour
-- l'application. Mais il n'existait alors AUCUN chemin pour redonner un
-- proprietaire a un restaurant vivant qui n'en a plus : un INSERT d'une
-- seconde ligne pour la meme personne bute sur l'index unique non partiel
-- idx_admin_users_email_tenant (tenant_id, email), meme si l'ancienne ligne
-- est retiree. Le seul autre moyen aurait ete de desactiver le declencheur,
-- ce qui est interdit. Cas reel (pre-vol MIG5 du 2026-12-11) : la demo de la
-- revue Apple `atfood-demo-apple` n'a qu'un gerant, et le proprietaire de la
-- plateforme a decide de lui donner le poste owner.
--
-- CE QUI CHANGE. Seule la premiere garde de la branche UPDATE. L'octroi passe
-- si et seulement si TOUTES ces conditions tiennent :
--   - la session n'a AUCUN jeton d'API (request.jwt.claims et
--     request.jwt.claim.role vides) : l'application, PostgREST et service_role
--     en ont toujours un. Seule une connexion directe d'operateur (psql en
--     postgres) n'en a pas ; elle pourrait deja desactiver le declencheur :
--     l'exception ne donne rien de plus a qui que ce soit ;
--   - la session nomme la ligne visee dans le reglage de transaction
--     attabl.octroi_proprietaire (un UPDATE d'operateur par megarde ne passe
--     donc pas) ;
--   - la ligne reste active, vivante, sur le meme restaurant et le meme compte ;
--   - le restaurant est vivant et n'a AUCUN autre proprietaire vivant.
-- Le RETRAIT du poste owner reste refuse a tous, sans exception.
--
-- CE QUI NE CHANGE PAS. Le reste du corps est celui de
-- 20261205230000_fermeture_restaurant_sans_proprietaire.sql, a l'identique.
-- Le declencheur garder_proprietaire_trg n'est ni renomme ni recree
-- (condition de MIG5). La fonction ne lit ni `role` ni le jeton
-- d'invitation : les gardes 0.e de MIG5 et le pre-vol (12 fonctions lisant
-- role, 1 lisant le jeton) restent valables (request.jwt.claim.role est exclu
-- de leur recherche, comme dans admin_users_plafond_sieges).
--
-- NUMERO. 20261205235000 : AU-DESSUS du marqueur de supabase/schema.sql
-- (20261205210000) et de 20261205230000 dont il repart, et SOUS les versions
-- figees de L3-B (20261206010000) et de MIG5 (20261206020000) : MIG5 doit rester
-- superieure a tout numero present sur origin/main le jour ou elle est deplacee.
--
-- PROCEDURE PERMANENTE D'OPERATEUR. La porte reste en place apres usage, et
-- apres MIG5 : c'est la procedure normale pour redonner un proprietaire a un
-- restaurant vivant qui n'en a plus. Qui : seul un operateur connecte
-- directement a la base en postgres (psql, sans jeton d'API). Comment : dans
-- UNE transaction, `select set_config('attabl.octroi_proprietaire',
-- '<id de la ligne admin_users>', true);` puis l'UPDATE de postes vers
-- '{owner}', puis remettre le reglage a ''. Sur le modele de
-- supabase/migrations-differees/proprietaire-demo-atfood.sql, qui verifie
-- l'etat de depart avant d'ecrire. Pourquoi le risque est nul : ce role peut
-- deja desactiver le declencheur ou ecrire n'importe quelle ligne ; la porte
-- ne lui donne rien de plus, et elle reste fermee a l'application, a
-- PostgREST et a service_role (toujours porteurs d'un jeton). Elle ne sert
-- qu'a un restaurant sans aucun proprietaire vivant, et le retrait reste
-- refuse a tous.
--
-- MISE EN PRODUCTION. Depuis le checkout principal a jour :
-- `cd "$(git rev-parse --show-toplevel)" && bash scripts/roles-jour-j.sh proprietaire-demo`,
-- qui enregistre cette version, applique ce fichier et
-- supabase/migrations-differees/proprietaire-demo-atfood.sql dans UNE
-- transaction, apres sauvegarde, puis verifie. Pas de BEGIN/COMMIT ici : un
-- COMMIT dans le fichier validerait la transaction du script avant l'octroi.
-- Elle ne retire aucun acces. Idempotente (CREATE OR REPLACE).
--
-- Test : supabase/tests/rls/octroi_proprietaire_operateur.test.sql.

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION private.garder_proprietaire() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_nom text;
  v_slug text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF ('owner' = ANY (OLD.postes)) IS DISTINCT FROM ('owner' = ANY (NEW.postes)) THEN
      -- Seule exception : l'OCTROI par un operateur de la base (session sans
      -- jeton d'API, donc ni l'application ni PostgREST), qui nomme la ligne
      -- dans attabl.octroi_proprietaire, pour un restaurant vivant sans aucun
      -- proprietaire vivant, a une ligne active et vivante qui reste sur le
      -- meme restaurant et le meme compte. Le retrait reste refuse a tous.
      IF 'owner' = ANY (OLD.postes)
         OR coalesce(nullif(current_setting('request.jwt.claims', true), ''),
                     nullif(current_setting('request.jwt.claim.role', true), '')) IS NOT NULL
         OR coalesce(current_setting('attabl.octroi_proprietaire', true), '') <> OLD.id::text
         OR NEW.is_active IS NOT TRUE OR NEW.deleted_at IS NOT NULL
         OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.user_id IS DISTINCT FROM OLD.user_id
         OR NOT EXISTS (
           SELECT 1 FROM public.tenants AS t WHERE t.id = OLD.tenant_id AND t.deleted_at IS NULL)
         OR EXISTS (
           SELECT 1 FROM public.admin_users AS o
            WHERE o.tenant_id = OLD.tenant_id AND o.id <> OLD.id
              AND 'owner' = ANY (o.postes) AND o.deleted_at IS NULL) THEN
        RAISE EXCEPTION 'the owner poste cannot be granted or removed' USING ERRCODE = '42501';
      END IF;
    END IF;
    IF 'owner' = ANY (OLD.postes)
       AND (NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.user_id IS DISTINCT FROM OLD.user_id) THEN
      RAISE EXCEPTION 'the owner row cannot be reassigned' USING ERRCODE = '42501';
    END IF;
    -- Desactiver le proprietaire d'un restaurant ouvert. Les gestes d'equipe
    -- ecrivent en service_role : sans cette garde, la seule protection etait
    -- le controle de l'application. Les gestes de la PLATEFORME restent permis
    -- et se reconnaissent a ce qu'ils datent la ligne : bannir (`banned_at`)
    -- ou retirer (`deleted_at`). Un geste d'equipe n'ecrit que `is_active`.
    IF 'owner' = ANY (OLD.postes)
       AND OLD.is_active IS DISTINCT FROM false AND NEW.is_active IS FALSE
       AND NEW.banned_at IS NULL AND NEW.deleted_at IS NULL
       AND EXISTS (
         SELECT 1 FROM public.tenants AS t WHERE t.id = OLD.tenant_id AND t.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'the owner of a live restaurant cannot be deactivated' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  -- DELETE : interdit tant que le restaurant existe et n'est pas ferme. Deux
  -- cascades passent, parce que la ligne parente n'est plus visible quand la
  -- cascade arrive :
  --   - depuis tenants (suppression du restaurant) ;
  --   - depuis auth.users (suppression du compte, geste de la plateforme seule :
  --     `authenticated` n'a aucun droit sur auth.users). Un DELETE direct sur
  --     admin_users, compte present, reste refuse.
  -- delete_my_account sur un restaurant ferme passe aussi. user_id est NOT NULL ;
  -- un NULL est tout de meme traite comme un compte present (refus).
  IF 'owner' = ANY (OLD.postes)
     AND EXISTS (
       SELECT 1 FROM public.tenants AS t WHERE t.id = OLD.tenant_id AND t.deleted_at IS NULL) THEN
    IF OLD.user_id IS NULL
       OR EXISTS (SELECT 1 FROM auth.users AS u WHERE u.id = OLD.user_id) THEN
      RAISE EXCEPTION 'the owner of a live restaurant cannot be removed' USING ERRCODE = '42501';
    END IF;
    -- Cascade depuis auth.users : si le dernier proprietaire vivant part, le
    -- restaurant est ferme comme par la console (suppression douce).
    IF OLD.deleted_at IS NULL
       AND NOT EXISTS (
         SELECT 1
         FROM public.admin_users AS o
         JOIN auth.users AS u ON u.id = o.user_id
         WHERE o.tenant_id = OLD.tenant_id
           AND o.id <> OLD.id
           AND 'owner' = ANY (o.postes)
           AND o.deleted_at IS NULL) THEN
      UPDATE public.tenants AS t
         SET deleted_at = now(), deleted_by = NULL, is_active = false
       WHERE t.id = OLD.tenant_id AND t.deleted_at IS NULL
      RETURNING t.name, t.slug INTO v_nom, v_slug;
      IF FOUND THEN
        INSERT INTO public.platform_audit_log
          (actor_user_id, actor_email, action, target_type, target_id, target_label,
           tenant_id, reason, metadata)
        VALUES
          (NULL, NULL, 'soft_delete_tenant', 'tenant', OLD.tenant_id,
           v_nom || ' (' || v_slug || ')', OLD.tenant_id,
           'suppression du compte proprietaire',
           jsonb_build_object('acteur', 'systeme',
                              'declencheur', 'suppression du compte auth.users',
                              'admin_user_id', OLD.id));
      END IF;
    END IF;
  END IF;
  RETURN OLD;
END;
$function$;
REVOKE ALL ON FUNCTION private.garder_proprietaire() FROM PUBLIC, anon, authenticated, service_role;
