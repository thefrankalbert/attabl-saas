-- Refonte des roles, LOT 4, PR A (ADDITIVE). Conception : conception-lot4.md v2,
-- sections A.7 et A.8, avec les corrections du contre-audit v2 (N1).
--
-- CE QUE CETTE MIGRATION AJOUTE, sans retirer aucun acces :
--   1. L'invitation par LIEN (canal 'lien') : pas d'adresse a la creation, un
--      prenom prevu facultatif. L'employe ouvre le lien recu par WhatsApp et
--      entre avec Google, ou change le lien en invitation par e-mail.
--   2. L'EMPREINTE du jeton (`token_hash`, sha256) pour les deux canaux. Le
--      nouveau code n'ecrit plus que l'empreinte ; la colonne `token` reste
--      pour l'ancien code pendant la fenetre de deploiement et sera retiree en
--      PR C. Un declencheur de compatibilite calcule l'empreinte quand l'ancien
--      code ecrit `token` (insertion et renvoi).
--   3. Le controle de l'invitant EN BASE, dans la transaction d'adhesion, pour
--      les deux canaux : l'invitant doit etre vivant, dans ce restaurant, avoir
--      `team.manage` en entier, et detenir chaque droit que l'invitation donne
--      (postes, reglages du restaurant par poste, reglage par personne).
--   4. Le numero de l'employe comme CONTACT facultatif (jamais un identifiant),
--      recopie dans `admin_users.phone` a l'adhesion puis EFFACE de
--      l'invitation (minimisation : l'invitation acceptee n'est jamais purgee,
--      le numero ne doit pas y survivre au membre).
--
-- CONTRE-AUDIT v2, N1. Une exception PL/pgSQL annule l'instruction qui l'a
-- levee, donc l'UPDATE qui la precede : `status = 'expired'` ou `'cancelled'`
-- suivi d'un RAISE ne laissait aucune trace. Les deux fonctions d'adhesion
-- posent donc le statut puis RENVOIENT `{"error": "<CODE>"}` sans exception.
-- Le service traduit le code en refus. Prouve par roles_lot4_invitation_lien.
--
-- FENETRE DE DEPLOIEMENT (migration appliquee AVANT le code) : l'ancien code
-- ecrit `token` (le declencheur pose l'empreinte), lit `token` (toujours la),
-- et appelle `accept_invitation_membership`, dont seuls deux cas changent de
-- forme : invitation expiree (l'ancien code la refuse deja avant l'appel) et
-- invitant qui n'a plus les droits (nouveau refus, rendu en jsonb que l'ancien
-- code ne lit pas : aucune ligne n'est creee, l'ecran annonce a tort un succes,
-- ET un compte d'authentification reste sans restaurant, ce qui bloque une
-- reinvitation sans session : audit PR #550 F2). La fenetre doit donc etre la
-- PLUS COURTE possible : appliquer cette migration juste avant la promotion du
-- code, jamais la veille. Un renvoi fait par le NOUVEAU code efface desormais le
-- jeton en clair (`token = null`), l'ancien lien meurt aussi pour l'ancien code.
--
-- SECURITE. Fonctions nouvelles : search_path vide, EXECUTE retire a PUBLIC,
-- anon et authenticated ; `accept_link_invitation` est executable par
-- `service_role` seul. Aucune fonction n'ecrit `role` : le declencheur
-- `aa_admin_users_sync_postes` le projette depuis `postes` jusqu'a MIG5.
--
-- Rejouable : colonnes et index en IF NOT EXISTS, contraintes sous garde
-- `pg_constraint`, fonctions en CREATE OR REPLACE, declencheur recree.
--
-- A MESURER AVANT LA PRODUCTION : la reprise `UPDATE ... SET token_hash`
-- declenche `aa_invitations_sync_postes` sur chaque ligne historique (sans effet
-- sur les donnees : postes inchanges). Compter les lignes de `invitations`.
--
-- Retour arriere (procedure dans le fichier) :
--   supabase/retour-arriere/20261205150000_roles_lot4_a_invitation_lien_additif.sql

BEGIN;

-- ===========================================================================
-- 1. Colonnes
-- ===========================================================================
ALTER TABLE public.invitations
  ADD COLUMN IF NOT EXISTS canal text NOT NULL DEFAULT 'email',
  ADD COLUMN IF NOT EXISTS prenom_prevu text,
  ADD COLUMN IF NOT EXISTS telephone_contact text,
  ADD COLUMN IF NOT EXISTS token_hash text,
  ADD COLUMN IF NOT EXISTS accepted_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.invitations ALTER COLUMN email DROP NOT NULL;
ALTER TABLE public.invitations ALTER COLUMN token DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_invitations_accepted_user_id
  ON public.invitations (accepted_user_id);

-- ===========================================================================
-- 2. Contraintes (sous garde : la migration se rejoue sans erreur)
-- ===========================================================================
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invitations_canal_check'
                   AND conrelid = 'public.invitations'::regclass) THEN
    ALTER TABLE public.invitations
      ADD CONSTRAINT invitations_canal_check CHECK (canal IN ('email', 'lien'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invitations_canal_email'
                   AND conrelid = 'public.invitations'::regclass) THEN
    ALTER TABLE public.invitations
      ADD CONSTRAINT invitations_canal_email CHECK ((canal = 'email') = (email IS NOT NULL));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invitations_prenom_borne'
                   AND conrelid = 'public.invitations'::regclass) THEN
    ALTER TABLE public.invitations
      ADD CONSTRAINT invitations_prenom_borne
      CHECK (prenom_prevu IS NULL OR char_length(prenom_prevu) BETWEEN 1 AND 60);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invitations_telephone_borne'
                   AND conrelid = 'public.invitations'::regclass) THEN
    ALTER TABLE public.invitations
      ADD CONSTRAINT invitations_telephone_borne
      CHECK (telephone_contact IS NULL OR telephone_contact ~ '^\+?[0-9]{8,15}$');
  END IF;
END
$do$;

-- ===========================================================================
-- 3. Empreinte du jeton : reprise de l'existant, puis presence obligatoire
-- ===========================================================================
UPDATE public.invitations
   SET token_hash = encode(sha256(convert_to(token, 'UTF8')), 'hex')
 WHERE token_hash IS NULL AND token IS NOT NULL;

DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invitations_jeton_present'
                   AND conrelid = 'public.invitations'::regclass) THEN
    ALTER TABLE public.invitations
      ADD CONSTRAINT invitations_jeton_present CHECK (token_hash IS NOT NULL);
  END IF;
END
$do$;

CREATE UNIQUE INDEX IF NOT EXISTS invitations_token_hash_unique
  ON public.invitations (token_hash);

-- Declencheur de compatibilite (retire en PR C) : l'ancien code ecrit `token`,
-- l'empreinte suit. Le nouveau code n'ecrit jamais `token`.
CREATE OR REPLACE FUNCTION private.invitations_empreinte_jeton()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $function$
BEGIN
  IF NEW.token IS NOT NULL THEN
    NEW.token_hash := encode(sha256(convert_to(NEW.token, 'UTF8')), 'hex');
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.invitations_empreinte_jeton() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS invitations_empreinte_jeton ON public.invitations;
CREATE TRIGGER invitations_empreinte_jeton
  BEFORE INSERT OR UPDATE OF token ON public.invitations
  FOR EACH ROW EXECUTE FUNCTION private.invitations_empreinte_jeton();

-- ===========================================================================
-- 4. Droits de colonnes : ni l'empreinte ni le numero ne se lisent hors serveur
-- ===========================================================================
GRANT SELECT (canal, prenom_prevu, accepted_user_id) ON public.invitations TO authenticated;

-- ===========================================================================
-- 5. Niveau d'un droit donne par un TABLEAU de postes et un reglage
-- ===========================================================================
-- Meme resolution que private.niveau_droit_membre (lot 3) : reglage par
-- personne d'abord, sinon le meilleur niveau des postes (reglage du restaurant
-- par poste, sinon la matrice). Parite verifiee par le test pgTAP du lot 4.
CREATE OR REPLACE FUNCTION private.niveau_droit_postes(
  p_tenant uuid, p_postes text[], p_overrides jsonb, p_perm text)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  IF p_perm IS NULL OR NOT (p_perm = ANY (private.codes_droits())) THEN RETURN NULL; END IF;
  IF 'owner' = ANY (coalesce(p_postes, '{}'::text[])) THEN RETURN 'full'; END IF;
  IF p_overrides IS NOT NULL AND p_overrides ? p_perm THEN
    RETURN CASE WHEN (p_overrides -> p_perm) = 'true'::jsonb THEN 'full' END;
  END IF;
  RETURN (
    SELECT CASE max(CASE x.niveau WHEN 'full' THEN 2 WHEN 'limited' THEN 1 ELSE 0 END)
             WHEN 2 THEN 'full' WHEN 1 THEN 'limited' END
    FROM (
      SELECT CASE
               WHEN pp.permissions ? p_perm THEN
                 CASE WHEN (pp.permissions -> p_perm) = 'true'::jsonb THEN 'full' END
               ELSE m.niveau
             END AS niveau
      FROM unnest(coalesce(p_postes, '{}'::text[])) AS p(poste)
      LEFT JOIN public.poste_permissions AS pp
             ON pp.tenant_id = p_tenant AND pp.poste = p.poste
      LEFT JOIN private.matrice_postes() AS m
             ON m.poste = p.poste AND m.droit = p_perm
    ) AS x
  );
END;
$function$;
REVOKE ALL ON FUNCTION private.niveau_droit_postes(uuid, text[], jsonb, text)
  FROM PUBLIC, anon, authenticated;

-- ===========================================================================
-- 6. L'invitation reste-t-elle dans les droits de son invitant ?
-- ===========================================================================
CREATE OR REPLACE FUNCTION private.invitation_dans_les_droits_de_l_invitant(p_invitation_id uuid)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_inv public.invitations%ROWTYPE;
  v_code text;
  v_donne text;
  v_detenu text;
BEGIN
  SELECT * INTO v_inv FROM public.invitations WHERE id = p_invitation_id;
  IF NOT FOUND THEN RETURN false; END IF;
  -- L'invitant est une ligne de CE restaurant (niveau_droit_membre exige deja
  -- is_active et deleted_at nul, mais ne regarde pas le restaurant).
  IF NOT EXISTS (SELECT 1 FROM public.admin_users AS a
                  WHERE a.id = v_inv.invited_by AND a.tenant_id = v_inv.tenant_id) THEN
    RETURN false;
  END IF;
  IF private.niveau_droit_membre(v_inv.invited_by, 'team.manage') IS DISTINCT FROM 'full' THEN
    RETURN false;
  END IF;
  FOREACH v_code IN ARRAY private.codes_droits() LOOP
    v_donne := private.niveau_droit_postes(v_inv.tenant_id, v_inv.postes,
                                           v_inv.permission_overrides, v_code);
    v_detenu := private.niveau_droit_membre(v_inv.invited_by, v_code);
    IF (CASE v_donne WHEN 'full' THEN 2 WHEN 'limited' THEN 1 ELSE 0 END)
     > (CASE v_detenu WHEN 'full' THEN 2 WHEN 'limited' THEN 1 ELSE 0 END) THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$function$;
REVOKE ALL ON FUNCTION private.invitation_dans_les_droits_de_l_invitant(uuid)
  FROM PUBLIC, anon, authenticated;

-- ===========================================================================
-- 7. Adhesion par lien (parcours Google et "deja connecte")
-- ===========================================================================
-- Renvoie {"tenantId", "tenantSlug"} ou {"error": CODE}. Codes :
--   INVITATION_NOT_FOUND, INVITATION_EXPIRED (statut pose a 'expired'),
--   INVITER_NOT_ALLOWED (statut pose a 'cancelled'), INVITER_SELF,
--   MEMBER_REMOVED, ALREADY_MEMBER.
CREATE OR REPLACE FUNCTION public.accept_link_invitation(
  p_token_hash text, p_user_id uuid, p_email text, p_full_name text, p_phone text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_inv public.invitations%ROWTYPE;
  v_slug text;
  v_email text := lower(trim(coalesce(p_email, '')));
BEGIN
  IF p_token_hash IS NULL OR p_user_id IS NULL OR v_email = '' THEN
    RETURN jsonb_build_object('error', 'INVITATION_NOT_FOUND');
  END IF;

  SELECT * INTO v_inv FROM public.invitations
   WHERE token_hash = p_token_hash AND canal = 'lien' AND status = 'pending'
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'INVITATION_NOT_FOUND');
  END IF;

  IF v_inv.expires_at < now() THEN
    UPDATE public.invitations SET status = 'expired' WHERE id = v_inv.id;
    RETURN jsonb_build_object('error', 'INVITATION_EXPIRED');
  END IF;

  IF NOT private.invitation_dans_les_droits_de_l_invitant(v_inv.id) THEN
    UPDATE public.invitations SET status = 'cancelled' WHERE id = v_inv.id;
    RETURN jsonb_build_object('error', 'INVITER_NOT_ALLOWED');
  END IF;

  -- Le gerant ne consomme pas son propre lien avec son compte.
  IF EXISTS (SELECT 1 FROM public.admin_users AS a
              WHERE a.id = v_inv.invited_by AND a.user_id = p_user_id) THEN
    RETURN jsonb_build_object('error', 'INVITER_SELF');
  END IF;

  IF EXISTS (SELECT 1 FROM public.admin_users AS a
              WHERE a.tenant_id = v_inv.tenant_id
                AND (a.user_id = p_user_id OR lower(a.email) = v_email)
                AND a.deleted_at IS NOT NULL) THEN
    RETURN jsonb_build_object('error', 'MEMBER_REMOVED');
  END IF;

  IF EXISTS (SELECT 1 FROM public.admin_users AS a
              WHERE a.tenant_id = v_inv.tenant_id
                AND (a.user_id = p_user_id OR lower(a.email) = v_email)) THEN
    RETURN jsonb_build_object('error', 'ALREADY_MEMBER');
  END IF;

  INSERT INTO public.admin_users (user_id, tenant_id, email, full_name, phone, is_active,
                                  postes, permission_overrides, created_by)
  VALUES (p_user_id, v_inv.tenant_id, v_email,
          coalesce(nullif(trim(p_full_name), ''), v_inv.prenom_prevu, v_email),
          coalesce(nullif(trim(p_phone), ''), v_inv.telephone_contact),
          true, v_inv.postes, v_inv.permission_overrides, v_inv.invited_by);

  UPDATE public.invitations
     SET status = 'accepted', accepted_at = now(), accepted_user_id = p_user_id,
         telephone_contact = NULL
   WHERE id = v_inv.id;

  SELECT t.slug INTO v_slug FROM public.tenants AS t WHERE t.id = v_inv.tenant_id;
  RETURN jsonb_build_object('tenantId', v_inv.tenant_id, 'tenantSlug', coalesce(v_slug, ''));
END;
$function$;
REVOKE ALL ON FUNCTION public.accept_link_invitation(text, uuid, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_link_invitation(text, uuid, text, text, text)
  TO service_role;

-- ===========================================================================
-- 8. Adhesion par e-mail : controle de l'invitant et numero de contact
-- ===========================================================================
-- Meme signature et memes droits qu'avant. Changements : search_path vide (noms
-- qualifies), une invitation par lien est refusee ici (elle passe par
-- accept_link_invitation), expiration et invitant refuse rendus en jsonb (N1),
-- numero de contact recopie, `accepted_user_id` renseigne, `role` plus ecrit
-- (projete depuis `postes` par le declencheur).
CREATE OR REPLACE FUNCTION public.accept_invitation_membership(
  p_invitation_id uuid, p_user_id uuid, p_full_name text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_inv public.invitations%ROWTYPE;
  v_slug text;
BEGIN
  SELECT * INTO v_inv
    FROM public.invitations
   WHERE id = p_invitation_id
     AND status = 'pending'
     AND canal = 'email'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVITATION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF v_inv.expires_at < now() THEN
    UPDATE public.invitations SET status = 'expired' WHERE id = v_inv.id;
    RETURN jsonb_build_object('error', 'INVITATION_EXPIRED');
  END IF;

  IF NOT private.invitation_dans_les_droits_de_l_invitant(v_inv.id) THEN
    UPDATE public.invitations SET status = 'cancelled' WHERE id = v_inv.id;
    RETURN jsonb_build_object('error', 'INVITER_NOT_ALLOWED');
  END IF;

  INSERT INTO public.admin_users (
    user_id, tenant_id, email, full_name, phone, is_active, postes, permission_overrides, created_by
  ) VALUES (
    p_user_id, v_inv.tenant_id, v_inv.email,
    coalesce(nullif(trim(p_full_name), ''), v_inv.email),
    v_inv.telephone_contact,
    true, v_inv.postes, v_inv.permission_overrides, v_inv.invited_by
  );

  UPDATE public.invitations
     SET status = 'accepted', accepted_at = now(), accepted_user_id = p_user_id,
         telephone_contact = NULL
   WHERE id = v_inv.id;

  SELECT t.slug INTO v_slug FROM public.tenants AS t WHERE t.id = v_inv.tenant_id;

  RETURN jsonb_build_object('tenantId', v_inv.tenant_id, 'tenantSlug', coalesce(v_slug, ''));
END;
$function$;
REVOKE ALL ON FUNCTION public.accept_invitation_membership(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_invitation_membership(uuid, uuid, text) TO service_role;

COMMIT;
