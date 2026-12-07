-- Supprimer un utilisateur depuis le tableau de bord Supabase (auth.users).
--
-- POURQUOI. "Delete user" echouait ("Database error deleting user") pour 6
-- comptes sur 8 en production (mesure en lecture seule, 2026-12-07) :
--   1. private.garder_proprietaire() refusait le DELETE en cascade de la ligne
--      admin_users du proprietaire d'un restaurant vivant (5 comptes) ;
--   2. trois cles etrangeres vers auth.users sans ON DELETE (NO ACTION) :
--      menu_items_image_uploaded_by_fkey (3 comptes),
--      dish_photo_drafts_created_by_fkey (1), ai_credits_ledger_user_id_fkey (0).
--
-- CE QUI CHANGE.
--   - menu_items.image_uploaded_by et ai_credits_ledger.user_id : ON DELETE
--     SET NULL (colonnes nullables). Le plat et l'ecriture de credits sont des
--     donnees du restaurant, on ne garde que le lien vers la personne. C'est ce
--     que faisait deja delete_my_account a la main.
--   - dish_photo_drafts.created_by : ON DELETE CASCADE. La colonne est NOT NULL
--     (un brouillon sans auteur n'existe pas dans le modele), aucun chemin du
--     code n'ecrit dans cette table (src/lib/storage/orphan-rules.ts), et
--     delete_my_account supprimait deja les brouillons de l'auteur. Le fichier
--     du stockage devient orphelin et part au balayage des orphelins.
--   - private.garder_proprietaire() : le DELETE de la ligne du proprietaire
--     passe quand la ligne auth.users de OLD.user_id n'existe plus, c'est-a-dire
--     dans la cascade d'une suppression de compte. Seule la plateforme
--     (service_role par l'API admin GoTrue, ou le tableau de bord) peut
--     supprimer une ligne auth.users : `authenticated` n'a aucun droit sur
--     auth.users ni DELETE sur admin_users. Un DELETE direct sur admin_users,
--     compte present, reste refuse pour tout le monde, service_role compris.
--     Meme modele que l'exception existante de la cascade depuis tenants.
--     CONSEQUENCE ASSUMEE : le restaurant reste alors sans proprietaire ; c'est
--     le geste explicite de la plateforme.
--
-- CE QUI NE CHANGE PAS. Le declencheur garder_proprietaire_trg n'est ni
-- renomme ni recree (un declencheur `aa_` de MIG5 depend de l'ordre
-- alphabetique). Aucune fonction controlee par MIG5 n'est touchee. La fonction
-- ne lit pas admin_users.role.
--
--   - Cles vers admin_users sans ON DELETE, atteintes par la cascade
--     auth.users -> admin_users (audit adversarial, constat C1) :
--       admin_users_created_by_fkey : SET NULL (colonne nullable). C'est ce que
--         delete_admin_user_atomic et delete_my_account font deja a la main.
--       invitations_invited_by_fkey : DROP NOT NULL puis SET NULL. Une
--         invitation sans invitant est REFUSEE a l'acceptation : en base,
--         private.invitation_dans_les_droits_de_l_invitant rend false (aucune
--         ligne admin_users d'id NULL), accept_invitation_membership et
--         accept_link_invitation l'annulent avec INVITER_NOT_ALLOWED ; dans
--         l'application, inviterStillAllows rend 'denied' sans lecture. Le
--         renvoi (resendInvitation) ne change pas invited_by, l'acceptation
--         reste refusee. On garde l'historique, on perd seulement l'invitant.
--       cash_sessions_opened_by_fkey (DROP NOT NULL), counted_by, closed_by :
--         SET NULL. CHOIX : la trace financiere d'une caisse, ce sont ses
--         montants, dates et ecart, qui restent ; le lien vers la personne
--         suit la regle deja retenue pour orders.cashier_id, orders.comped_by,
--         payments.created_by et house_accounts.settled_by (SET NULL). Bloquer
--         rendait insupprimable tout proprietaire ayant tenu la caisse une
--         fois, ce qui annulait la correction. Aucune ecriture applicative :
--         l'insertion passe par une fonction qui pose toujours opened_by, et
--         l'affichage lit private.nom_membre, qui rend NULL (deja gere).
--
-- INVENTAIRE COMPLET (schema.sql au marqueur 20261205210000, 17 cles vers
-- auth.users, 24 vers admin_users) : apres cette migration, aucune n'est en NO
-- ACTION ni RESTRICT. Les tables videes en cascade (autorisations,
-- codes_responsables, essais_code_employes, reminder_preferences, reminders,
-- table_assignments, user_preferences, user_sessions, account_deletion_requests,
-- alertes_nouvelle_connexion, notification_reads, restaurant_groups) ne sont
-- referencees que par tenants.group_id, en SET NULL.
--
-- ORDRE DE MISE EN PRODUCTION. Indifferent vis-a-vis du code : elle ne retire
-- aucun acces, elle relache une garde et huit contraintes. La garde applicative
-- de la meme PR (inviterStillAllows, invited_by NULL -> 'denied') n'est qu'un
-- confort : sans elle, une invitation orpheline est refusee quand meme (lecture
-- en erreur -> refus "reessayez", et la base la refuse de toute facon). Ordre :
--   1. lancer les requetes de lecture du rapport (etat avant) ;
--   2. appliquer ce fichier (transactionnel : tout ou rien). Les ADD CONSTRAINT
--      posent un verrou bref sur auth.users, admin_users, invitations,
--      cash_sessions, menu_items, dish_photo_drafts et ai_credits_ledger, le
--      temps de valider des tables petites ;
--      lock_timeout borne l'attente a 5 s, rejouer si elle expire ;
--   3. relancer les requetes de lecture (etat apres), puis supprimer un compte
--      de test depuis le tableau de bord.
-- Idempotent : rejouable sans effet.

BEGIN;

SET LOCAL lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Cles etrangeres vers auth.users (meme nom de contrainte)
-- ---------------------------------------------------------------------------
ALTER TABLE public.menu_items
  DROP CONSTRAINT IF EXISTS menu_items_image_uploaded_by_fkey,
  ADD CONSTRAINT menu_items_image_uploaded_by_fkey
    FOREIGN KEY (image_uploaded_by) REFERENCES auth.users (id) ON DELETE SET NULL;

ALTER TABLE public.ai_credits_ledger
  DROP CONSTRAINT IF EXISTS ai_credits_ledger_user_id_fkey,
  ADD CONSTRAINT ai_credits_ledger_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES auth.users (id) ON DELETE SET NULL;

ALTER TABLE public.dish_photo_drafts
  DROP CONSTRAINT IF EXISTS dish_photo_drafts_created_by_fkey,
  ADD CONSTRAINT dish_photo_drafts_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES auth.users (id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- 1 bis. Cles vers admin_users atteintes par la cascade (meme nom)
-- ---------------------------------------------------------------------------
ALTER TABLE public.admin_users
  DROP CONSTRAINT IF EXISTS admin_users_created_by_fkey,
  ADD CONSTRAINT admin_users_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES public.admin_users (id) ON DELETE SET NULL;

ALTER TABLE public.invitations
  ALTER COLUMN invited_by DROP NOT NULL,
  DROP CONSTRAINT IF EXISTS invitations_invited_by_fkey,
  ADD CONSTRAINT invitations_invited_by_fkey
    FOREIGN KEY (invited_by) REFERENCES public.admin_users (id) ON DELETE SET NULL;

ALTER TABLE public.cash_sessions
  ALTER COLUMN opened_by DROP NOT NULL,
  DROP CONSTRAINT IF EXISTS cash_sessions_opened_by_fkey,
  ADD CONSTRAINT cash_sessions_opened_by_fkey
    FOREIGN KEY (opened_by) REFERENCES public.admin_users (id) ON DELETE SET NULL,
  DROP CONSTRAINT IF EXISTS cash_sessions_counted_by_fkey,
  ADD CONSTRAINT cash_sessions_counted_by_fkey
    FOREIGN KEY (counted_by) REFERENCES public.admin_users (id) ON DELETE SET NULL,
  DROP CONSTRAINT IF EXISTS cash_sessions_closed_by_fkey,
  ADD CONSTRAINT cash_sessions_closed_by_fkey
    FOREIGN KEY (closed_by) REFERENCES public.admin_users (id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------------
-- 2. Garde du proprietaire : la cascade d'une suppression de compte passe
-- ---------------------------------------------------------------------------
-- Corps STOCKE de depart : supabase/schema.sql (identique a
-- 20261128100200_gardes_prix_et_proprietaire.sql, aucune redefinition depuis).
-- Seul le bloc DELETE change.
CREATE OR REPLACE FUNCTION private.garder_proprietaire() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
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
       SELECT 1 FROM public.tenants AS t WHERE t.id = OLD.tenant_id AND t.deleted_at IS NULL)
     AND (OLD.user_id IS NULL
          OR EXISTS (SELECT 1 FROM auth.users AS u WHERE u.id = OLD.user_id)) THEN
    RAISE EXCEPTION 'the owner of a live restaurant cannot be removed' USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END;
$function$;
REVOKE ALL ON FUNCTION private.garder_proprietaire() FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
