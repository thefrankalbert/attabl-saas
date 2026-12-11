-- Fermer le restaurant quand le compte de son dernier proprietaire est supprime.
--
-- POURQUOI. Depuis 20261205220000_suppression_utilisateurs_auth.sql, supprimer
-- depuis le tableau de bord Supabase (auth.users) le compte du proprietaire
-- d'un restaurant vivant reussit : la cascade retire sa ligne admin_users, et
-- le restaurant restait OUVERT sans aucun proprietaire. Personne ne pouvait plus
-- le gerer ni le fermer depuis l'application. Decision du proprietaire
-- (2026-12-07) : dans ce cas, le restaurant est ferme automatiquement par une
-- suppression DOUCE, exactement comme "Supprimer" dans la console plateforme.
-- Rien n'est efface : le restaurant reste restaurable depuis la console.
--
-- CE QUI CHANGE. Seul le corps de private.garder_proprietaire(), branche DELETE
-- "cascade depuis auth.users" (ligne auth.users de OLD.user_id absente). Si :
--   - la ligne supprimee porte le poste owner et n'est pas retiree
--     (OLD.deleted_at IS NULL) ;
--   - le restaurant est vivant (tenants.deleted_at IS NULL) ;
--   - il ne reste AUCUN autre proprietaire vivant : autre ligne owner du meme
--     restaurant, non retiree, dont le compte auth.users existe encore (meme
--     critere que la garde : l'existence de la ligne). Aujourd'hui l'index
--     unique admin_users_un_proprietaire interdit deux proprietaires vivants :
--     la condition reste vraie en pratique, elle protege la regle si l'index
--     est un jour relache ;
-- alors le restaurant recoit EXACTEMENT ce qu'ecrit la console
-- (platform-admin.service.ts, softDeleteTenant) :
--   UPDATE tenants SET deleted_at = now(), deleted_by = NULL, is_active = false
--   WHERE id = ... AND deleted_at IS NULL
-- deleted_by est NULL (la console y met l'operateur ; ici il n'y en a pas, et
-- la cle tenants_deleted_by_fkey vise auth.users, dont la ligne vient de
-- partir). Le statut d'abonnement n'est pas touche, comme dans la console.
-- Invariants des restaurants : is_active = false satisfait
-- tenants_abonnement_inutilisable_implique_inactif ("gele implique inactif") ;
-- les declencheurs de tenants qui voient l'UPDATE (nom unique par groupe sur
-- deleted_at, date d'essai, updated_at) sont ceux que l'UPDATE de la console
-- declenche deja.
-- Journal : la console ecrit une ligne platform_audit_log ; on ecrit la meme
-- (action soft_delete_tenant, target_type tenant, target_label "nom (slug)"),
-- acteur NULL (actor_user_id et actor_email), raison "suppression du compte
-- proprietaire", metadata {"acteur": "systeme", ...}.
-- Plusieurs proprietaires supprimes dans la meme instruction : les lignes
-- auth.users sont toutes parties quand les cascades arrivent, la premiere
-- cascade ferme le restaurant, les suivantes le trouvent ferme et passent.
--
-- CE QUI NE CHANGE PAS.
--   - Un DELETE direct de la ligne du proprietaire, compte present, reste
--     refuse pour tout le monde, service_role compris.
--   - Un restaurant deja supprime n'est pas touche (ni date, ni journal).
--   - La cascade depuis tenants (suppression definitive du restaurant) passe
--     comme avant, sans rien ecrire.
--   - Le declencheur garder_proprietaire_trg n'est ni renomme ni recree
--     (condition de MIG5). Aucune fonction controlee par MIG5 n'est touchee.
--     La fonction ne lit pas admin_users.role (seulement postes).
--
-- AUTRES CHEMINS QUI SUPPRIMENT UN COMPTE (verifies le 2026-12-07) : aucun
-- n'atteint la nouvelle branche.
--   - delete_my_account : refuse le proprietaire unique d'un restaurant vivant
--     ('sole_owner:...'), et supprime la ligne admin_users AVANT auth.users,
--     compte present : la garde refuse avant toute fermeture. EXECUTE retire a
--     authenticated (20261205100000).
--   - request_account_deletion : ne supprime rien, enregistre une demande.
--   - account-deletion.service.ts (personnel) et retention.service.ts :
--     refusent le proprietaire d'un restaurant ouvert ou ne traitent que des
--     restaurants fermes, et effacent en douceur (deleteUser(id, true)) : la
--     ligne auth.users reste, aucune cascade.
--
-- ORDRE DE MISE EN PRODUCTION. Apres 20261205220000 (deja appliquee). Elle ne
-- retire aucun acces et ne depend d'aucun code : ordre indifferent vis-a-vis du
-- deploiement. Ordre :
--   1. lancer les requetes de lecture du rapport (etat avant) ;
--   2. appliquer ce fichier (transactionnel : tout ou rien ; CREATE OR REPLACE
--      d'une fonction, verrou bref, lock_timeout 5 s, rejouer s'il expire) ;
--   3. relancer les requetes de lecture (etat apres : corps stocke).
-- Idempotent : rejouable sans effet.

BEGIN;

SET LOCAL lock_timeout = '5s';

-- Corps de depart : 20261205220000_suppression_utilisateurs_auth.sql. Le bloc
-- UPDATE est inchange ; seul le bloc DELETE change.
CREATE OR REPLACE FUNCTION private.garder_proprietaire() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_nom text;
  v_slug text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF ('owner' = ANY (OLD.postes)) IS DISTINCT FROM ('owner' = ANY (NEW.postes)) THEN
      RAISE EXCEPTION 'the owner poste cannot be granted or removed' USING ERRCODE = '42501';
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

COMMIT;
