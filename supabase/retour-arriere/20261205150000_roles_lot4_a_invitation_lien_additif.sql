-- Retour arriere de 20261205150000_roles_lot4_a_invitation_lien_additif.sql.
--
-- ATTENTION DEPUIS MIG5 (20261206020000) : ce fichier lit et ecrit
-- `admin_users.role`, `invitations.role` et `invitations.token`, colonnes
-- retirees par MIG5. Il echoue tel quel. Le jouer seulement APRES le retour de
-- MIG5 (supabase/retour-arriere/20261206020000_roles_lot4_c_retrait_role_et_jeton.sql),
-- qui recree ces colonnes.
--
-- PROCEDURE (conception-lot4 A.7, F7), dans cet ordre :
--   1. Revenir d'abord a l'ANCIEN CODE (celui d'avant la PR A). Le nouveau code
--      appelle accept_link_invitation et n'ecrit que `token_hash` : il casse
--      des que ce fichier est applique.
--   2. Appliquer ce fichier. Il ANNULE toutes les invitations en attente qui
--      n'ont pas de jeton en clair : les liens WhatsApp (l'ancien ecran suppose
--      `email` non nul) et les invitations e-mail creees par le nouveau code
--      (l'ancien code les cherche par `token`). Le gerant les renvoie.
--   3. `email` et `token` ne redeviennent NOT NULL que s'il ne reste aucune
--      ligne sans eux (les lignes annulees gardent leur historique : dans ce
--      cas les colonnes restent nullables, ce qui ne gene pas l'ancien code).
--
-- Corps d'origine d'accept_invitation_membership recopie de supabase/schema.sql
-- (instantane 20261204181400).
BEGIN;

UPDATE public.invitations
   SET status = 'cancelled'
 WHERE status = 'pending'
   AND (canal = 'lien' OR token IS NULL);

CREATE OR REPLACE FUNCTION "public"."accept_invitation_membership"("p_invitation_id" "uuid", "p_user_id" "uuid", "p_full_name" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_inv invitations%ROWTYPE;
  v_slug text;
BEGIN
  SELECT * INTO v_inv
  FROM invitations
  WHERE id = p_invitation_id
    AND status = 'pending'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVITATION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF v_inv.expires_at < now() THEN
    UPDATE invitations SET status = 'expired' WHERE id = v_inv.id;
    RAISE EXCEPTION 'INVITATION_EXPIRED' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO admin_users (
    user_id, tenant_id, email, full_name, role, is_active, postes, permission_overrides, created_by
  ) VALUES (
    p_user_id, v_inv.tenant_id, v_inv.email,
    COALESCE(NULLIF(trim(p_full_name), ''), v_inv.email),
    v_inv.role, true, v_inv.postes, v_inv.permission_overrides, v_inv.invited_by
  );

  UPDATE invitations SET status = 'accepted', accepted_at = now() WHERE id = v_inv.id;

  SELECT slug INTO v_slug FROM tenants WHERE id = v_inv.tenant_id;

  RETURN jsonb_build_object('tenantId', v_inv.tenant_id, 'tenantSlug', COALESCE(v_slug, ''));
END;
$$;
REVOKE ALL ON FUNCTION public.accept_invitation_membership(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.accept_invitation_membership(uuid, uuid, text) TO service_role;

DROP FUNCTION IF EXISTS public.accept_link_invitation(text, uuid, text, text, text);
DROP FUNCTION IF EXISTS private.invitation_dans_les_droits_de_l_invitant(uuid);
DROP FUNCTION IF EXISTS private.niveau_droit_postes(uuid, text[], jsonb, text);

DROP TRIGGER IF EXISTS invitations_empreinte_jeton ON public.invitations;
DROP FUNCTION IF EXISTS private.invitations_empreinte_jeton();

DROP INDEX IF EXISTS public.invitations_token_hash_unique;
DROP INDEX IF EXISTS public.idx_invitations_accepted_user_id;

ALTER TABLE public.invitations
  DROP CONSTRAINT IF EXISTS invitations_jeton_present,
  DROP CONSTRAINT IF EXISTS invitations_telephone_borne,
  DROP CONSTRAINT IF EXISTS invitations_prenom_borne,
  DROP CONSTRAINT IF EXISTS invitations_canal_email,
  DROP CONSTRAINT IF EXISTS invitations_canal_check;

-- Les lignes 'lien' annulees n'ont pas d'adresse : on garde leur historique,
-- donc `email` ne redevient NOT NULL que s'il n'en reste aucune.
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.invitations WHERE email IS NULL) THEN
    ALTER TABLE public.invitations ALTER COLUMN email SET NOT NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.invitations WHERE token IS NULL) THEN
    ALTER TABLE public.invitations ALTER COLUMN token SET NOT NULL;
  END IF;
END
$do$;

ALTER TABLE public.invitations
  DROP COLUMN IF EXISTS accepted_user_id,
  DROP COLUMN IF EXISTS token_hash,
  DROP COLUMN IF EXISTS telephone_contact,
  DROP COLUMN IF EXISTS prenom_prevu,
  DROP COLUMN IF EXISTS canal;

COMMIT;
